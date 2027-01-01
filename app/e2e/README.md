# End-to-end tests

`e2e/` holds three Playwright suites:

| Folder | Suite | Config | What it does |
| --- | --- | --- | --- |
| `e2e/app/` | Application | `playwright.app.config.ts` | Drives the real console in Chromium, signed in by bypass, with the API served by Mock Service Worker (MSW). |
| `e2e/tests/` | Storybook | `playwright.config.ts` | Visual regression: compares screenshots of stable stories with committed baselines. |
| `e2e/stack/` | Authenticated stack | `playwright.stack.config.ts` | Real API, PostgreSQL, gateway, signed local identity and SSE; the billing screens against what the API composes and decides itself; and the shared scenarios of `api/tests/scenarios` through the gateway, with no browser. Runs on pull requests that touch the stack, and every night on `main`. |

Interactions of an isolated component do not belong in Playwright. Write them as a story with a `play` function, run by `pnpm run test:stories`. The [testing documentation](../docs/06-testing/README.md) says how to choose between the kinds of test, and [integration tests](../docs/06-testing/integration-tests.md) explains how each suite runs.

Every command on this page runs from `app/`. Install Chromium once with `pnpm exec playwright install chromium`, and run `pnpm run generate` on a fresh clone: the mock models validate their data against the generated API client.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm run test:e2e:app` | Runs the application suite. Playwright builds the app with the E2E switches into `dist-e2e/` (`dist-e2e-<port>/` on another port) and serves it with `vp preview` on port 3100, which must be free (`E2E_APP_PORT` moves it). |
| `pnpm run test:e2e:stack` | Builds an isolated Compose stack, runs the five authenticated smokes, the four about billing and the shared scenarios, and removes its data. Needs Docker. Arguments after the script name go to Playwright: `pnpm run test:e2e:stack shared-scenarios`. |
| `pnpm run test:e2e:dev-mock` | Runs the real dev mock command and verifies its seeded world after reload. No stack. |
| `pnpm run test:cel-engine:browser` | After `build:wasm`, tests the app's loader and half-typed CEL rules in Chromium. |
| `pnpm run test:e2e` | Runs the Storybook suite. Every test is skipped unless `CI` or `VISUAL_TESTS=true` is set. |
| `VISUAL_TESTS=true pnpm run test:e2e` | Builds a static Storybook, serves it on port 6006 with `python3` and runs the visual tests. |
| `pnpm run test:e2e:visual:update:linux` | Rewrites the visual baselines in the Linux Playwright Docker image. Needs a running Docker daemon, and also runs from the repository root. |
| `pnpm run test:e2e:coverage:app` | Runs the application suite with V8 coverage, against the dev server rather than a build. See [coverage](../docs/06-testing/coverage.md). |
| `pnpm run test:e2e:report` | Opens the last HTML report. |
| `pnpm run test:e2e:codegen:app`, `pnpm run test:e2e:codegen:storybook` | Open Playwright's code generator on `http://127.0.0.1:3100` or `http://127.0.0.1:6006`. See [Codegen](#codegen). |

[Scripts](../docs/00-getting-started/scripts.md) lists the rest.

The application suite runs against a **production build**, not the dev server.
`webServer` in `playwright.app.config.ts` builds the app into a folder of its own,
`dist-e2e` (`dist-e2e-<port>` on another port), so that a build you made yourself in
`dist/` is left alone, and serves it with `vp preview` on `127.0.0.1:3100`. A page then
loads a handful of bundled chunks instead of the source modules the dev server
transforms and serves one request at a time, which is
what made a navigation cost seconds. The build explicitly disables local auth and the dev mock
switches, enables E2E bypass/MSW, clears the token of the platform flag service,
and names the Kaiten Cloud the mocks stand for (`https://kaiten-cloud.test/api`, with
a publishable key) for the Plan & usage page: those switches are folded into the bundle
at build time, so the standard command works even when the shell or `.env.local` enables local
auth. It builds and starts a fresh server every time, and takes a few seconds to build locally (longer on a runner) before it is ready.
Only `E2E_COVERAGE=true` keeps the dev server: V8 coverage maps back to the sources
through the source maps the dev server serves.

What a production build changes for a spec:

- **Pages are fast.** A spec that read a result without waiting for it (`writes[1]` straight after a click, a `waitFor*` armed after `goto` that the page already answered) passed on the slow dev server and fails here. Poll with `expect.poll` or `expect(...).toPass`, and arm a wait before the action that triggers it.
- **The logger.** `logger.warn`, `logger.track` and the `window.__KAITEN_E2E_TRACK__` hook only act in development and in a build made with `VITE_E2E_MSW=true`, which is this suite's (`src/lib/logger.ts`). A real production build contains none of that code. `assertions/tracking.ts` and the specs that read console warnings rely on it.
- **No React StrictMode double effects.** StrictMode doubles effects and renders in development only, so this suite no longer exercises that. The dev mock bootstrap smoke (`pnpm run test:e2e:dev-mock`), which serves the app in development, still does, and so do the unit tests that render under `StrictMode`.
- **The address of the app is the configured one.** Use the `baseURL` fixture, never `http://127.0.0.1:3100`: `E2E_APP_PORT=3120 pnpm run test:e2e:app` runs the suite on another port.

`E2E_NOW` plays a run at another date: set it to an ISO instant
(`E2E_NOW=2027-01-31T10:00:00Z pnpm run test:e2e:app`) and `app-test` fixes the time of every page at that instant,
timers still running, before any page script. A spec that freezes the clock itself (`page.clock`) keeps its own date;
the others, which read the real one, are the ones a moved date shows. A date a spec or a scenario computes before the page
loads ("20 days from now") reads `e2eNow()` from `_support/clock.ts`, so that the page and its data agree on the day. Without
`E2E_NOW` nothing changes.

The default app project is Chromium. `ALL_BROWSERS=true pnpm run test:e2e:app
--project=firefox --project=webkit` runs the focused browser smoke (read,
navigation, form, initial focus and focus return). These projects block service
workers and use MSW's in-page fallback; notification SSE is tested on the real
stack. App E2E CI explicitly selects Chromium for its full shards and both
other engines for a separate smoke job. Storybook's collected reference stories
have blocking Axe checks; the Linux Chromium visual suite keeps its existing
baselines.

To run part of the application suite, or to debug it, call Playwright with the app config:

```bash
pnpm exec playwright test -c playwright.app.config.ts e2e/app/customers
pnpm exec playwright test -c playwright.app.config.ts e2e/app/customers/customers.read.spec.ts --ui
pnpm exec playwright test -c playwright.app.config.ts e2e/app/customers/customers.read.spec.ts --headed
pnpm exec playwright test -c playwright.app.config.ts e2e/app/customers/customers.read.spec.ts --debug
```

The `test:e2e:ui`, `test:e2e:headed`, `test:e2e:debug` and `test:e2e:all` scripts read the default config, `playwright.config.ts`: they act on the Storybook suite.

Before you push a change to `e2e/`, run `pnpm run lint`, `pnpm run typecheck:e2e` and `pnpm run check:e2e-contracts`. App CI runs all three.

## Structure

```txt
e2e/
├── app/
│   ├── _support/             # what the specs of every pack build on, one file per area
│   │   ├── app-test.ts       # `test` and `expect` for specs, with optional V8 coverage; fails a test on an undeclared API request, a refusal the API does not answer, or an uncaught exception of the page
│   │   ├── clock.ts          # `e2eNow`: what "now" is for a date a spec or a scenario computes before the page loads, the instant of `E2E_NOW` when the run is played at one; `e2eNowInstant`: that instant, at which `app-test` fixes the time of every page
│   │   ├── coverage.ts
│   │   ├── page-errors.ts    # the uncaught exceptions of the page that the suite lives with, each with its reason (empty unless a defect of the console is known and not fixed)
│   │   ├── language.ts       # `startInLanguage`: makes every page the test loads start in a language, for a spec that goes on to navigate; `persistLanguage`: stores it for a page already loaded, to reload and assert
│   │   ├── assertions/       # shared expectations: toasts, accessibility (`expectAccessibleInBothThemes`: no violation in the dark theme or the light one, the page left in the theme it was in), a dialog's focus trap, a page with no sideways scroll, a table that fits its container, a control that stays inside its card, a control a thumb can press (`expectReachable`), names that come in a given order down the page, tracked events, `recordWrites`, the writes a page sent (given `['GET']`, the reads, with their query), and `delayRequests`, which holds the requests that match back for a while so that a spec can look at the screen before the API has answered, `holdRequests`, which holds them until the spec releases them (`reached` counts the ones that came, `release` lets them answer), so that it can do what it has to while the API has not answered, `refuseRequests`, which answers the first ones with a problem document, as a service that is down would, for a read no model refuses, `pressTwiceInOneFrame`, which presses a control twice in one task, `pressOutsideSheet` (`overlay.ts`), which presses the overlay beside a sheet, where no role finds it, at a point that the widest sheet leaves to it, and fails on a viewport too narrow for that, the history assertions of `history.ts` for a dialog that has its own address (`arriveFromAnotherPage` opens a page and follows a link of the console from it, so that the page it leads to has an entry of the console below it, `expectEntryBelow` proves that it has, `expectBackLeavesFor` proves that the back button leaves a page for the page before it and opens no dialog, `expectOnlyEntry` proves that a page is the only entry of the console, and `followInAnotherTab` follows a link with ctrl or cmd held, proves that a tab asks for its address, and leaves that tab in the background), and `readConsoleStorage`, which reads what the console keeps in the storage of the browser without the state of the mocked API that the suite keeps there
│   │   ├── session-scopes.ts # `signInWithScopes`: signs the page in as a session whose token carries given scopes, to check what a person who may not write sees
│   │   ├── contracts/        # parseContract: checks a model's data against the generated Zod schemas; parseAuditEventContract: the same for an audit trail event, by its name
│   │   ├── drivers/          # page objects for screens, dialogs and forms
│   │   ├── fixtures/         # builders for reusable entities
│   │   ├── mocks/            # install-*-app-mocks.ts: put a model's state into the page
│   │   ├── shared-scenarios/ # the reading and the comparison of `api/tests/scenarios`, shared by the console's unit runner and the stack's
│   │   └── model/            # in-memory state behind the mocks
│   └── <pack>/               # one folder per object, workspace or cross-cutting concern
│       ├── <pack>.scenarios.ts   # test data, where the pack owns some
│       └── <subject>.<intent>.spec.ts
├── tests/
│   ├── _storybook-helpers.ts
│   ├── visual-regression.spec.ts
│   └── visual-regression.spec.ts-snapshots/chromium/   # the baselines
└── AI_E2E_GUIDE.md
```

The packs under `e2e/app/` fall in three groups:

- **Objects**, one folder each: `customers/` (with the specs of the anonymous checkouts under Customers: the list, the panel, the gates, French, and the customer whose slug is the path of the list), `entitlements/` (with the form's choice of what a limit applies to, the instance or each resource, which an existing entitlement shows locked: `entitlements.limit-scope.spec.ts`, and its exclusion with a combined usage, which sums counters of the whole instance and never offers one that counts per resource: `entitlements.combined.spec.ts`), `feature-catalog/` (the Features of the product with their stage, their target and their history, over the `featureCatalog` slot: `FeatureCatalogAppModel` and its scenarios, `createFeatureCatalogModel` with eleven Features each there for a case a screen must draw, which `FEATURES` of `feature-catalog.world.ts` names, `createEmptyFeatureCatalogModel`, `createLongHistoryFeatureCatalogModel` with a Feature of 125 history entries, `createUnusualValuesFeatureCatalogModel` with two Features whose values are valid and unusual (an author known by an id alone, a note on several lines, a year below 1000, a name, a slug, a description, tags and a note of one unbroken word), which `UNUSUAL_FEATURES` names, and `createManyFeaturesCatalogModel` with 230 Features, and `createFeatureLinksCatalogModel` with those eleven and three more that are linked to feature flags and to entitlements (several flags in each role and in none, links that ended by an unlink and by the deletion of what they named, entitlements that Instances are granted, Releases named as carrying one of them), which `LINKED_FEATURES` of `feature-catalog.links-world.ts` names, installed by `installFeatureCatalogAppMocks`, or by `installFeatureCatalogWorld` with the Releases of the organization beside them, which the dialog of a change of stage names, and the feature flags and the entitlements a link may name (`createLinkableFlagsModel`, `createLinkableEntitlementsModel`, or the ones a spec passes as the third argument, `{ entitlements, flags, releases }`); `createLongLinksFeatureCatalogModel` is one Feature linked to flags and entitlements whose names have no place to break, with `createLongLinkedFlagsModel` and `createLongLinkedEntitlementsModel`, `createLongReleaseLinksCatalogModel` three Features with long names, two of them linked to Releases whose versions are as long and the third free for the dialog, with `createLongReleasesModel` as the Releases of the page, each shipping a Component whose name is long and one of them with a UUID as its id, and `createSevenLinkedFeaturesCatalogModel` seven Features that grant the entitlement `seats`, which its page folds (`feature-catalog.links-long-world.ts`); a Feature with links is seeded with the link steps of `buildFeatureRecord` (`flagLink` and `entitlementLink`, each with the action, the object and the role, and `carried`, with the action and the Release), which write the link rows and the history entries together: a seed that carries `FLAG_LINK`, `ENTITLEMENT_LINK` or `CARRIED` entries that name a Release without the matching link rows, or the rows without the entries, throws when the model is built, so a spec never makes a history entry by hand with `buildFeatureHistoryEntry` for a link; the people, the target and the Release deleted since that the journals of the Features name, `ADA`, `GRACE`, `aimedAt` and `DELETED_RELEASE`, are declared with the builders of `_support/fixtures/build-feature.ts`, which the stories and the unit tests import too; the model answers as the handlers of `api/internal/modules/features` do, which `src/__tests__/feature-catalog-integration.test.ts` holds to what the API's integration tests state, and a spec arms a refusal for a race with `model.setNextProblem('changeFeatureStage', { code, detail, status })`; its specs are `features.read` (the list with its search, filters and sorts, the page of a Feature and its timeline), `features.read-errors`, `features.read-edges` (a slow history, values with no place to break a line, and the timeline for values the default scenario has none of), `features.list-columns` (the choice of columns, the sort by creation date and the tooltip of "+n"), `features.french` (with `features.french-timeline`, `features.french-forms`, `features.french-stage`, `features.french-stage-refusals`, `features.french-actions` and `features.french-empty`, which read each screen and each dialog in French, and `features.french-check`, which holds the check of `feature-catalog.french.ts` that no key and no English is left on a French screen, in its text and in the placeholders, names and titles of its controls, bar what the API wrote), `features.access` (who may see and do what by the scopes of a token, told from `SESSION_SCOPES` of `session-scopes.ts`: a session that only reads, one that writes, and the controls each is offered), `features.access-refusals` (a session with no scope of the Features, and the API's refusal of a write the console offered), `features.access-releases` (the Releases a change of stage can name, which take a scope of their own), `features.create` (a Feature created in its dialog, its tags, its slug, the refusals of the API, and a session that may not write), `features.update` (the details and the target of a Feature changed, the entry each change of target writes, and another tab playing; a race is played with `model.updateFeature(...)`, `model.changeFeatureStage(...)` or `model.deleteFeature(...)` followed by `updateMswMocks(page, 'featureCatalog', model)`), `features.dialog-leaving` (how each dialog is left, from the list, from a row and from the page, and when its address was opened directly, with what the back button then shows, a Cancel pressed twice in one task, which goes back once, and a write that is on its way, which Cancel, Escape and the cross do not call off and the back button does not follow), `features.stage` (a Feature moved to another stage from its page and from its row, with a Release and a note, the warning of the answer, Archive, and the refusals of the API; the dialog names the Releases of the organization, so `installFeatureCatalogWorld` installs a model of the Release pages beside the Features', and the two are linked: `createStagedReleaseModel()`, which is `createSupersededReleaseModel()` with staging having run v1.4.0 before it moved on, so that a warning on archiving finds a zone that moved on and two that did not) and `features.delete` (a Feature deleted from its page and from its row, what a Feature that left Planned offers instead, and the race of one that leaves Planned meanwhile), `features.links-releases` (a Release linked and unlinked from the card of the Releases, a Release already linked left out, a refusal said in the dialog, the ended rows, the switch kept through a reload, and the entry each write records in the timeline), `features.links-flags` and `features.links-entitlements` (a flag or an entitlement linked, its role changed where it is shown, a flag another Feature serves refused in the dialog, an unlink after its confirmation, the links that ended behind the switch, and the entry each write records in the timeline), `features.links.dialog-leaving` (how the three dialogs that link, routes over the page of a Feature, are left: by Cancel, Escape, the cross, a save and the back button, opened from the page or by their address), `features.links-address` (the switches of the ended links, which are in the address: a reload, a shared address, the back button, the page that stays where it was and the dialogs that keep them), `features.links-flag-page` (the card of the Feature a flag serves on its page, and the link made, given a role and ended from there, over the models of the Features and of the flags served together), `features.links-flag-page.dialog-leaving` (how the dialog of that page, a route over its Overview, is left) and `features.links-entitlement-page` (the card of the Features linked to an entitlement on its page, and the links made and ended from there, over the models of the Features and of the entitlements served together), `features.links-entitlement-page.dialog-leaving` (how the dialog of that page, a route over its Overview, is left), `features.links-release-page` (the card of the Features a release is named as carrying, on its page, the links made and ended from there, what the scopes of a token offer on it, and the deletion of a release: what it ends, what the back button then shows, where a person who opened another release meanwhile stays, and the refusal of one that was deployed), `features.links-release-page.dialog-leaving` (how the dialog of that page is left), `features.links-access` (the links by the scopes of a token, on the pages of a Feature, of a flag and of an entitlement: a reader, a writer that may not read the flags, the entitlements or the Releases, and a session that may not read the Features on the other two pages), `features.links-across-pages` (one link followed from the page of a flag, of an entitlement or of a release to the page of the Feature and back, with no reload) and `features.french-links` (every text of the cards, the dialogs, the confirmation, the toasts, the ended rows, the warning on archiving with its plural and the timeline rows that name a role, and what the three pages say when there is nothing to do, in French) and `features.french-releases` (the same for the Releases, on the page of a Feature and on the page of a release, with the refusals of a release's deletion), driven by `FeatureCatalogDriver` (the list, the page and the timeline), `FeatureFormDriver` (the dialog that creates and changes a Feature), `FeatureFlagLinksDriver`, `FeatureEntitlementLinksDriver` and `FeatureReleaseLinksDriver` (the three cards of the links, their dialogs and the confirmation, in English or in French), `LinkedFeaturesCardDriver` (the card of the Features on the page of a flag, of an entitlement or of a release), `ObjectFeatureLinkDriver` (which adds what the page of a flag, of an entitlement or of a release does to a link: the dialog and the unlink), `FlagFeatureLinkDriver` (which adds to that the role of a flag's link) and `FeatureLifecycleDriver` (the change of stage, the archive and the delete, whose controls it finds by their words in English, or in French when it is built with `'fr'`), a spec building the drivers it uses, with `accessibility/accessibility.features.spec.ts`, `accessibility.features-forms` (a field that is refused), `accessibility.features-focus` (the focus a dialog holds and gives back), `accessibility.features-keyboard` and `accessibility.features-keyboard-form` (the list and the form used with the keyboard alone) and `accessibility.features-timeline` (the timeline is a list of `<time>` elements, and a keyboard keeps its place in it as it reads more or asks again), `accessibility.features-links` (the cards, the dialogs and the confirmations of the links on the three pages, and the Overview of a release, in both themes), `accessibility.features-releases` (the same for the Releases, on both pages), `accessibility.features-links-keyboard` (the links made, changed and ended with the keyboard alone, and where the focus is after each dialog, each row and each Retry) and `accessibility.features-releases-keyboard` (the same for the Releases, and the two Retry of the three cards of a Feature's links), and `mobile/mobile.features.spec.ts`, `mobile.features-dialogs.spec.ts`, `mobile.features-links.spec.ts` and `mobile.features-releases.spec.ts` (the narrowest phone, and for the card of a release's page 1024 px too), next to those of the other screens), `feature-flags/`, `instances/` (with the entitlement that counts per resource: `createResourcesInstancesModel` seeds one whose counters `InstanceEntitlementResources` keeps, and reports, reads, lists, deletes and refuses as the API does (a combined entitlement, which counts per instance and has no counter to report on, is refused on the four routes: the report as a combined entitlement, the three others as one that has no resources), so that the highest counter and the `resources` block of the instance's tab are computed and not written; `InstanceResourcesDriver` plays the vendor's product reporting through the API, and `instances.resources.spec.ts` follows a resource from its report to the list, the history filtered on it and its deletion), `licenses/`, `connectors/`, `access/` (the users and roles page, over the `access` slot of `access.scenarios.ts`, driven by `AccessDriver`: the lists, disabling a user, deleting a role, the 409 refusals of the last administrator and of a role in use, a session that may only read, and how the editors of a user and of a role are left; `AccessAppModel` answers `/me`, the users and the roles by the rules of the API, which `src/__tests__/access-mocks.test.ts` reads off the wire), and `webhooks/` (creating and editing a webhook on its page, and its deliveries: the Deliveries column, the dialog, resend, the History tab's detail, the refusals and the French reading, over the `webhooks` model of `webhooks.scenarios.ts`, driven by `WebhooksFormDriver`, `WebhooksListDriver` and `WebhooksDeliveriesDriver`; where the webhooks pages are shown stays in `integrations/integrations.webhooks.spec.ts`).
- **Webhook matrix**: `webhooks/webhooks.matrix.spec.ts` covers URL entry, switching, reload, search, coverage and editing. `webhooks/webhooks.matrix-layout.spec.ts` measures the toolbar at 375, 768, 820, 900, 1024, 1280 and 1440 px in English and French with 3 and 50 webhooks, checks a compact frame, the reachable legend at 375 x 667 and 375 x 812, aligned cell centres and the desktop's bounded scrolling with every group open at 1280 x 900 and 1280 x 600, and verifies focus past the pinned column. The view journey also verifies that both searches and manually opened groups survive view changes. Both use `_support/drivers/webhooks-matrix.driver.ts` and `createWebhooksMatrixModel` from `webhooks/webhooks.scenarios.ts`, through `installWebhooksAppMocks`. The accessibility and mobile packs reuse that scenario.
- **Billing**: `billing/` holds the scenarios of the billing capabilities (`BillingAppModel`) that every billing screen gates on, the invoices the specs read (`invoice-fixtures.ts`, `billing.scenarios.ts`), and the specs of the navigation, of what a billing link explains where billing is not there, and of the invoices of the organization: the list with its filters and export, one invoice and its actions, the usage behind a line, the handoff queue and the refusals of the API. The model of the invoices (`BillingInvoices`, behind `src/e2e/msw/billing-invoice-handlers.ts`) filters, pages, changes state and refuses as the API does, with its codes, and a spec arms a refusal on it with `armProblem`. The billing of an instance reads on the world of `billed-instances.ts` (the subscriptions, the upcoming invoice that would be held, the invoices, the journal of usage and where the retention begins; its clock is frozen so that periods are the same whatever day a spec runs) through `BillingSubscriptions`, which refuses a subscribe in the order and with the codes of the API, and the settings and the export of the data of the organization have their specs here too (`billing.settings.spec.ts`, `billing.data-export.spec.ts`). The screens of an instance, a customer and an entitlement that bill are specs of their own packs (`instances.billing`, `instances.subscribe`, `instances.usage-history`, `instances.freeze`, `customers.billing` and the three `delete-refusal`), on the slots of the billing and of the object together. The life of a subscription (cancelling it, moving it to another plan, changing its payment terms, taking a cancellation back, a trial at the start) is read on a world of its own, `lifecycle-world.ts`, with one instance for each state a subscription can be in, a license with versions on sale, a draft, a retired price and a price in another currency, and a family listed in the public catalog; it keeps to the clock of `BILLED_NOW` and answers through `SubscriptionLifecycle` (`billing-lifecycle.ts`, behind `BillingSubscriptions`), which refuses as the API does, with its codes, a period that ended and is being closed included (`BoundaryPending`, which a spec arms with `retryAfterSeconds: 1` so that the retry of the console is seen without a wait of a minute, or with `retryAfterSeconds: 60` and `times: 2` on the fake clock of the page, `page.clock.install` and `runFor`, to see the refusal that follows a second try). Its specs are in `instances/` (`instances.cancel`, `instances.plan-change`, `instances.terms`, `instances.lifecycle-states`, `instances.subscribe-trial`, driven by `InstanceLifecycleDriver`) and `licenses/` (`licenses.public-listing`, `prices.deprecate-plan-change`), with its accessibility, narrow phone and French specs next to those of the other billing screens, and `billing/billing.notification-links.spec.ts` follows the notifications of billing to the screens they link to. The screens of a license version's prices live in `licenses/`, with the model of what a version sells (`LicenseAppModel`: grants, prices, the invoice preview composed as the API does it, and the freezes of a billed version). The preview that names an instance, add-ons and a code is read on the vouchers world with the journal of the tokens an instance reported (`licenses/licenses.preview-world.ts`, `licenses.preview-scenario.spec.ts`). The add-ons have a pack of their own, `addons/`, on a world of its own (`addons.scenarios.ts`, installed on its three slots by `install-addons-world.ts`): a catalogue of add-ons in each state, the license families they fit, and the instances that hold them, one for each state of a subscription. The catalogue (`AddonCatalogue`, behind `src/e2e/msw/billing-addon-handlers.ts`) and what an instance holds (`InstanceAddons`) refuse as the API does, with its codes, a version that a live subscription holds included (`*.BillingActive`); the capability profile of the add-ons is `stackWithAddons`, the profile of `dev:mock`, where `stack` leaves them off for the many specs that do not ask for them. The specs of the pack are the catalogue (`addons.read`, `addons.lifecycle`, `addons.entitlements`, `addons.prices`, `addons.compatibility`), who may see and change it (`addons.access`) and its French reading (`addons.french`); what an instance holds is `instances/instances.addons.spec.ts`. What the add-ons of an instance put on its invoices (the fee of one removed before the boundary, billed in full over the window it was held, and the usage of one attached in the middle of the period, which has no license price) is read on `billing/addon-lines.ts` (`createAddonLinesModel`), by `billing/billing.addon-lines.spec.ts` for the invoice and the reports behind its usage line and by `instances/instances.billing-addon-lines.spec.ts` for the upcoming invoice the model composes from the attachments. The vouchers have a pack of their own, `vouchers/`, on a world of their own (`vouchers.scenarios.ts`, installed on its three slots by `install-vouchers-world.ts`, and built on the world of the add-ons): vouchers in each state (a discount being redeemed, a boost an instance holds, a draft, an archived one, one whose window closed, and one for each reason a code cannot be redeemed), what instances redeemed of them, and, in `vouchers.invoices.scenarios.ts`, invoices that discounts were composed on. The model (`BillingVouchers`, behind `src/e2e/msw/billing-voucher-handlers.ts`, with `billing-discounts.ts` composing the DISCOUNT lines of an invoice) checks, redeems, revokes and refuses as the API does, with its codes: a state derived from the window and the count, a boost that reads as expired past its window, an update of a published voucher that must restate what it keeps, and a subscribe that wraps the refusal of a code as `SubscribeInstance.VoucherInvalid`; the capability profile is `stackWithVouchers`. The specs of the pack are the list (`vouchers.read`), the wizard (`vouchers.create`), the page of a voucher (`vouchers.detail`), the invoices (`vouchers.invoices`), who may see and do what (`vouchers.access`) and the French reading (`vouchers.french`); what an instance redeemed is `instances/instances.vouchers.spec.ts`, and the accessibility and narrow phone specs are next to those of the other billing screens. Stripe, the payment provider, has no pack of its own: its screens are specs of the packs of the screens they are on, read on worlds that add its side to the ones above. `billing/stripe-fixtures.ts` holds the invoices Stripe collects in every state a console shows about one (open, charged to the card, a push that failed, a draft Stripe holds for review, amounts that differ, paid in Stripe since Kaiten last read it, a charge that needs the customer, queued), and the customers as Stripe holds them; `createStripeBillingModel` serves them on the capabilities the API answers now (`stackWithStripe`, which ships `stripe`, `chargeAutomatically` and `publicSurface` as the API answers them, `true`), with where Stripe stands as an option (`connected`, `connectedLive`, `available`, `notEntitled`, `vaultMissing`) and how its last pass went. `createStripeConnectorModels` pairs it with the connector (`connectors/connectors.scenarios.ts`), `createLifecycleStripeModels` is the lifecycle world on a deployment that offers Stripe, with a contract that can change provider and the invoices it has open, and `createStripeCustomersModels` is the customers with a card on file. The models behind them are `BillingProviders` (the provider's customers, payment methods, hosted pages, the health of billing and the pass that mirrors it) and `ConnectorAppModel` for Stripe's connector, which refuse as the API does, with its codes; a push is queued and its job runs when the invoice is read a second time, so a spec watches a page poll on the fake clock of the page, and leaves one queued for good (`stalledPushes`) or failing again (`pushFailures`) to see the rest. The specs are `connectors/connectors.stripe` (driven by `StripeConnectorDriver`), `billing/billing.health` (where Stripe stands in the settings, the health and the sync), `billing/billing.invoice-provider` and `billing/billing.invoice-provider-actions` (an invoice Stripe collects, and a push, a read back, a finalization and a void), `billing/billing.capabilities` (the tile, the navigation and the settings follow the providers the API lists, never the flags of `features`, which a spec makes lie to show it), `instances/instances.provider` (the provider and the collection method of a contract, and the invoices still open) and `customers/customers.payment-method` (`CustomerPaymentMethodDriver`), with `accessibility/accessibility.stripe`, `mobile/mobile.stripe` and `billing/billing.french-stripe` next to those of the other billing screens, and `e2e/bootstrap/dev-mock.spec.ts` checking that `dev:mock` answers every request of them. The publishable keys a web page reads the public catalog with have their specs in `integrations/` (`integrations.publishable-keys`, `.access`, `.french` and `.anonymous-checkout`, which reads the anonymous checkout and its Turnstile secret, driven by `PublishableKeysDriver`, on the world of `integrations.scenarios.ts`: billing on with the capabilities the API serves now, where `publicSurface` is shipped and enabled, and four keys, one revoked), with `accessibility/accessibility.publishable-keys`, `mobile/mobile.publishable-keys` and `mobile/mobile.publishable-keys.anonymous-checkout` next to those of the other billing screens. The settings of a license family (the fallback, the trial end and the reminder lead) are read in `licenses/licenses.family-settings.spec.ts`, on `createFamilySettingsCatalogModel`. The keys are `BillingPublishableKeys` (`billing-publishable-keys.ts`, behind `src/e2e/msw/billing-publishable-key-handlers.ts`), which refuses as the API does, with its codes, and never keeps a key but its last four characters: a spec asserts that the key issued is in no address and no storage of the browser (`readConsoleStorage`). How the limit of an entitlement of an instance is composed (the `provenance` and the `source` its usage carries, as the API sends them) has its spec in `instances/instances.entitlements-provenance.spec.ts`, driven by `InstanceEntitlementsDriver`, on the world of `createProvenanceInstancesModel`; the model of the instances composes the same provenance when an add-on or a boost changes a limit (`effective-entitlement.ts`).
- **A workspace**: `release-management/` covers releases, components and deployment zones together, because they form one workspace with shared state.
- **AI credits**: `ai/` holds the world of the AI screens (`ai.scenarios.ts`): `createAiWorldModels({ flag })` builds thirteen models, three credit pools (one granted and priced, one granted on a single version and through an add-on on another family, one empty), seven licence versions with twenty conversion rules covering the four levels of the resolution, and instances with their inference feed (snapshots, older rows without one, a rule edited since, a partial refund, a tombstone) and open reservations; `catalogue: 'large'` gives fifty-five models and four Enterprise versions, `billing: 'off'` refuses the add-on grants, `poolsNoLongerGranted` refuses a refund, and `installAiWorldMocks` (`_support/mocks/install-ai-app-mocks.ts`) installs it on the `ai`, entitlements, licenses and instances slots with the capability and the platform flag. The model (`AiAppModel`, behind `src/e2e/msw/ai-handlers.ts`) prices a call with the console's own engine. Its specs, driven by `AiRateCardDriver`, `AiUsageDriver` and `AiModelsDriver` (`_support/drivers/ai-*.driver.ts`), are the rate card (`pricing.read`, `pricing.rule-update`, `pricing.rule-create`, `pricing.unsent-changes`, `pricing.add-on`, `pricing.large-catalogue`, `pricing.access`), the AI usage of an instance and its charge receipt (`usage.read`, `receipt.read`, `receipt.refund`, `receipt.external-id`), the model list (`models.read`, `models.delete`), the old URLs (`navigation.redirects`) and the French reading (`ai.french`), with `accessibility/accessibility.ai.spec.ts` next to the others. A successful write re-evaluates the platform flags in the mock world, and the AI screens mount again: a spec waits on the state a write ends in, never on what is drawn in between. `src/__tests__/ai-mocks.test.ts` reads the answers of the same world off the wire.
- **Plan & usage**: `plan/` holds the organization's own plan on Kaiten Cloud (`/settings/plan`), which Kaiten's React SDK draws in customer-session mode. Its world (`plan.scenarios.ts`, over `_support/fixtures/build-kaiten-cloud-plan.ts`) is Northwind Software on Cloud Starter, free, with a card on file and three invoices of $0.00, and a catalogue that sells Cloud Growth ($79.00 a month, $790.00 a year). The plans grant what Kaiten's own entitlement catalogue names: managed customers and a month's webhook events are capped (9 of 25 and 870 of 1,000 on Starter, the second counted over November), instances and console users are unlimited with what is used of them (14 and 4), and vouchers and add-ons are capabilities of Growth; `createGrowthPlanModel` is the same organization once it moved to Growth, and `createPlanSessionRefusedModel` and `createPlanUnavailableOnceModel` the refusals of the session. `installPlanAppMocks` installs the `plan` slot and the `plan-billing` flag. The model (`PlanAppModel`, behind `src/e2e/msw/plan-handlers.ts`) mints saas-api's session (`POST /api/plan/session`, written by hand: `openapi.yaml` does not describe it, and it refuses with the codes the page reads) and answers, at the address the build names as its platform, the routes of the public surface the SDK reads: the portal and the invoices for that session, the catalogue for the console's publishable key, and the checkout, whose preview prices a plan and whose subscribe moves the organization to it, refusing in the order and with the codes of the API (`AlreadySubscribed` over a paid plan). Each route checks its credential as the API does (`PublicAuth.InvalidCredential`, `Auth.WrongCredentialKind`), and its answers are checked against the contract. The specs, driven by `PlanPageDriver`, are the portal, its usage and the session (`plan.read`), the refusals of the session and of the portal (`plan.errors`), the plans, the address and the checkout (`plan.change`) and the French reading (`plan.french`), with `accessibility/accessibility.plan` and `mobile/mobile.plan`. The page draws the portal in two parts around the SDK's usage block, so `portal()` of the driver is two elements and a spec reads a card by its title (`currentPlan()`, `paymentMethod()`) or the usage by its rows (`usage()`, `usageRow(name)`); `src/__tests__/plan-mocks.test.ts` reads the answers off the wire.
- **Read-only and cross-cutting checks**: `audit-trail/`, `dashboard/`, `notifications/`, `accessibility/` (axe, the focus trap of dialogs), `i18n/` and `mobile/` (a Pixel 5 viewport, and the 375 px width billing screens are checked at).

## Write an application spec

The rules the packs follow:

1. A simple object gets its own folder. A sub-domain that spans several features gets one workspace folder, as `release-management/` does.
2. Specs are named `<subject>.<intent>.spec.ts`. The subject is the pack or, in a workspace folder, the object the spec covers (`releases.create.spec.ts` in `release-management/`). The intent is what the user does or what the spec checks: `read`, `create`, `update`, `delete`, `errors`, `deploy`, `toggle`, `lifecycle`, `display-order` and so on. One spec file states one intention; a significant variant goes in its own file, not in a long test. A spec that proves how a dialog with its own address is left is `<subject>.dialog-leaving.spec.ts`, or `<subject>.<part>.dialog-leaving.spec.ts` where a pack has several (`instances.lifecycle.dialog-leaving.spec.ts`). `accessibility/` holds `accessibility.spec.ts`, the axe smoke over the main screens, and one spec for an area whose dialogs need more than that (`accessibility.licenses.spec.ts`: no violation, the focus held, Escape to close); `mobile/` does the same (`mobile.licenses.spec.ts`).
3. A pack that owns test data keeps it next to its specs in `<pack>.scenarios.ts`, as factories such as `createCustomersListModel()` that return a seeded model. `accessibility/`, `i18n/` and `mobile/` have none: they import the scenarios of the packs whose screens they visit.
4. `_support/` holds the drivers, mock installers, models and fixtures of every pack, one per area, even when a single pack uses them. Look there before you write a helper, and reuse a driver or a model instead of copying it into a spec.
5. Mocks are stateful. A create, an update or a deploy changes the model, and the screens that depend on it read the change back.
6. Locate elements by role, label, visible text or URL, and avoid CSS selectors. Hide an interaction that is fragile and recurrent in a driver.
7. Assert what the user sees: the URL, the heading, a toast, a row, a badge, an error message.
8. Import `test` and `expect` from `../_support/app-test`, not from `@playwright/test`, so that coverage collection works.
9. A dialog that has its own address is left by going back to where it was opened from. Its `*.dialog-leaving.spec.ts` opens the dialog after `arriveFromAnotherPage`, leaves it and ends with `expectBackLeavesFor`; opens it by its address (`page.goto`, or the method of its driver that wraps it), leaves it and ends with `expectOnlyEntry`; and, once for each family of dialogs that share a shell (`StackedFormDialog`, a `Dialog` or a `Sheet` that the dialog composes itself), presses its Cancel, or its Close where it has none, with `pressTwiceInOneFrame` and, if the family writes, holds the answer of one of its writes (`delayRequests`, `holdRequests`), goes back (`page.goBack()`, or `window.history.go(-n)` where the page it leads to is `n` entries below the dialog), lets the answer land and asserts that the person stays where the back button led. `recordWrites`, `delayRequests` and `holdRequests` act on the requests that leave the page, so they see nothing under the Firefox and WebKit projects, where service workers are blocked and the mocks answer inside the page: such a spec is for Chromium, as the whole suite is but the browser smoke. [Dialog via route](../docs/03-patterns/dialog-via-route.md#leaving-the-dialog) says the rule.

A spec, trimmed from `e2e/app/customers/customers.read.spec.ts`:

```ts
import { test } from '../_support/app-test';
import { CustomersListDriver } from '../_support/drivers/customers-list.driver';
import { installCustomerAppMocks } from '../_support/mocks/install-customer-app-mocks';
import { createCustomersListModel } from './customers.scenarios';

test.describe('customers read', () => {
  test('renders the customers list and filters by search text', async ({
    page,
  }) => {
    const model = createCustomersListModel();
    const list = new CustomersListDriver(page);

    await installCustomerAppMocks(page, model);
    await list.goto();

    await list.expectCustomerVisible('Acme Corp');
    await list.search('Beta');
    await list.expectCustomerHidden('Acme Corp');
  });
});
```

To test a failure, arm the model so that its next call fails, as `e2e/app/customers/customers.errors.spec.ts` does:

```ts
model.setNextCreateError(500); // the next create call answers with a 500
```

Most models keep the pending errors in an `ErrorInjector` (`e2e/app/_support/model/error-injector.ts`), which fails a call with a status. A refusal that the screen reads, with its code and its `detail`, is armed with `setNextProblem` on the license model (`model.setNextProblem('createPrice', { code, detail, status })`) and with `armProblem` on the models of the invoices, of the subscriptions and the billing defaults (`model.subscriptions.armProblem('subscribeInstance', { code, detail, status })`), of the catalogue of add-ons (`model.addons.armProblem('deleteAddon', ...)`) and of what an instance holds of them (`model.subscriptions.armProblem('setInstanceAddonQuantity', ...)`), of the vouchers and what instances redeemed of them (`model.vouchers.armProblem('redeemVoucher', ...)`), of the usage history (`instances.usageHistory.armProblem('listUsageReports', ...)`), of the customers (`customers.armProblem('update', ...)`) and, with `setNextProblem` again, of the Features (`model.setNextProblem('changeFeatureStage', ...)`, which takes `after` and `times` too, `setNextError` being for a bare status); `after` lets that many calls through first, to stop a sequence of calls halfway, `times` makes the refusal last that many calls in a row (one when it is left out), and `retryAfterSeconds` gives the refusal the `Retry-After` header of a period being closed.

What a screen sends is as much part of the behaviour as what it shows (an amount typed as `49.00` goes out as `4900`): `recordWrites(page, /^\/api\/licenses\/[^/]+\/prices$/)` from `app-test` returns the writes a page sends, with their JSON bodies, to assert once the call has answered. The mocks answer at once, which hides what happens in between (a row that left a list before its delete was refused, a button pressed twice): `delayRequests(page, { methods: ['DELETE'], ms: 1_000, pathname: /\/api\/entitlements\/[^/]+$/ })`, installed before `goto`, holds the matching calls back.

A page keeps the first model it is given for a slot: installing a second one for the same slot is ignored. A spec that arms a model (`armProblem` on the billing subscriptions, the invoices, the usage history or the customers) therefore installs it itself, and not in a shared `beforeEach` that already installed an unarmed one.

## Mock a new area

The mechanism is in [network mocks](../docs/06-testing/integration-tests.md#network-mocks-msw). A new area that specs must mock needs, in order:

1. A model class in `e2e/app/_support/model/<area>-app-model.ts`, with `static fromSerialized(...)` and `serializeForMsw()`. It imports nothing from Playwright, because `src/e2e/msw/` imports it too.
2. A `*-handlers.ts` set in `src/e2e/msw/`, registered by `browser.ts`. The bootstrap owns assembly, not object logic; `persistence.ts` owns sessionStorage updates. Build a REST handler from the operation's generated handler in `@/api-client/msw.gen` (`handleGetCustomer(...)`) rather than `http.get` and a path.
3. The slot's serialized payload in `e2e/app/_support/contracts/msw-slots.ts`. `MswSlotKey` derives from this canonical shape; installers are typed against each slot's model serialization.
4. An installer, `e2e/app/_support/mocks/install-<area>-app-mocks.ts`, that calls `installMswMocks(page, '<slot>', model)`.
5. Its scenario factories in `e2e/app/_support/scenario-registry.ts`, the canonical browser-free inventory. `scripts/check-e2e-contracts.ts` executes it through `pnpm run check:e2e-contracts`. Register explicit variants for factories with parameters; do not maintain a second list in another check.

MSW is the only mock implementation. `contracts/mock-transport.spec.ts` checks
wire statuses, bodies, one-shot failures and reload state. CI runs the full
Chromium suite, including notifications, in several shards (the matrix of `app-e2e.yml`). Firefox/WebKit use
the same handlers through MSW's in-page fallback when service workers are blocked.
Bootstrap results use separate output folders so concurrent local runs cannot
delete each other's trace artifacts.
Shared error mapping is in
`_support/contracts/mock-http.ts` and shared GraphQL operations in
`_support/model/graphql-operations.ts`, which also pages a list as the API does (`graphqlPage`: the limit asked for, the cursor of the next page). The scopes of the three documents of billing are `_support/contracts/graphql-scopes.ts`, copied from the pins of the API's `TestClientDocumentsRequireTheseScopes`: the router of the mocks refuses a whole document to a session whose token lacks one (`signInWithScopes`), with the 403 `Auth.MissingScope` the API answers, and serves a token that says nothing of its scopes. The other documents of the console are served to every session: the sessions of the specs hold the scopes of what they test, not always those of every document of a page. Models stay stateful and transport-neutral.
Handler order, fallbacks, statuses and reload persistence are preserved by the
structural split. See [browser mock adapter](../src/e2e/msw/README.md).

### Mock policy

- **Full E2E:** strict. `handlers.ts` assembles the same handlers in the browser
  and Node contract tests, with installed owners before sibling fallbacks.
  `shell-handlers.ts` declares empty sidebar preloads, notifications and the
  billing capabilities (billing off, which the side navigation reads on every
  page) and a 403 for the dashboard summary (a session without the scopes it
  needs, so that the lists that add the standing to their rows draw without it)
  only after those owners. A spec that reads the standing installs the
  `dashboard` slot, as `instances/instances.signals.spec.ts` does. That slot also answers the
  instances of its own summary, for the customers to watch of the dashboard, unless the spec
  installs the `instances` slot. A spec that needs billing on installs the
  `billing` slot (`installBillingAppMocks`, with a scenario of
  `billing/billing.scenarios.ts`). An undeclared `/api` call ends in a network error naming
  its method, URL and GraphQL operation; `app-test.ts` fails the test on it.
- **Problem codes:** a refusal a mock answers (status 400 or more, a JSON body with
  a `code`) must carry a code and a status that the API answers, from
  `app/error-codes.json` and the two files beside it. `app-test.ts` reads the
  responses the page receives and fails the test with the code, the status it got
  and the status the API answers. When a spec arms a refusal (`armProblem`,
  `setNextProblem`, `refuseNext`), give it the code of the situation as the Go
  answers it; a code made up on purpose takes the `Test.` prefix
  (`Test.BoundaryPending`). `Retry-After` is not checked. The check needs the
  service worker, so the in-page fallback of Firefox and WebKit is not judged. See
  [problem codes](../docs/06-testing/problem-codes.md), which also says how to add
  a code the console makes up to `app/error-codes.exceptions.json`.
- **Uncaught page errors:** `app-test.ts` listens to `pageerror` and fails the test
  that ran when the page raised an exception nothing caught, or left a rejected
  promise unhandled. A known defect of the console is listed, with a pattern and
  its reason, in `KNOWN_PAGE_ERRORS` of `_support/page-errors.ts`; see
  [uncaught page errors](../docs/06-testing/integration-tests.md#uncaught-page-errors).
- **Dev world:** `dev:mock` installs its shared model seeds, warns on an
  undeclared API call, and passes it through. Its inventory and cross-record
  consistency run under Vitest because its domain imports need Vite's env.
- **Partial notifications on a real stack:** only notifications are mocked;
  business API, platform flags and webhooks pass through.

Integration read-only stubs use the `integrationStubs` slot in strict MSW.
Without a webhooks stub the webhooks routes answer 404, as on a self-hosted
deployment, so the console hides them; `installEmptyWebhooksStub` serves them
empty, as Kaiten Cloud does, and `installWebhooksNotEntitledStub` refuses them,
as Kaiten Cloud does for an organization whose licence grants 0 webhook events.
A spec that creates or edits a webhook, or reads its deliveries, installs the
`webhooks` model instead (`installWebhooksAppMocks`, with a scenario of
`webhooks/webhooks.scenarios.ts`): a stateful saas-api that validates the
writes, keeps each webhook's secret, arms refusals (`refuseNext`) and stands for
a change made elsewhere (`mutateExternally`, then `updateMswMocks`). Its
deliveries come from one store of messages and attempts
(`_support/model/webhook-messages.ts`): a webhook's message list, one message,
a resend, and the history, one entry per attempt and at most 50 per webhook. A
resend adds a manual attempt that stays sending until the message is read a
second time, then settles, so a spec sees the console follow it without a
reload; `failNextResend` makes it fail. The deliveries specs freeze the clock at
`WEBHOOKS_DELIVERIES_NOW` so that relative times hold. A spec installs the model or a
stub, never both: the first handler that matches answers.
The dashboard error case is carried by the
dashboard model. A new scenario factory exported from any `*.scenarios.ts`
must appear in the registry: `check:e2e-contracts` discovers omitted factories
and new packs. The platform flags and read-only stubs are not business models.

## Authenticated stack

`scripts/test-stack.mjs` reuses the repository's Compose stack, under a random
project name with free host ports and a temporary credentials directory. It
reads the JIT-provisioned second tenant's ID from its isolated database, rather
than duplicating the backend's ID derivation. Tokens use HMAC-SHA-256 with a
per-run secret. It builds the API/seeder/migrator, waits for gateway readiness,
seeds local accounts,
and provisions a second tenant through JIT using a JWT signed with the run's
own secret. All API mocks and auth bypasses are disabled. It tests UI creation
and reload, missing/insufficient credentials, cross-tenant isolation, release
deployment read through REST and GraphQL, real notification SSE by cookie, and
organization switching. The switch uses the app's real local-account picker.

`billing-console.stack.spec.ts` is about the invoices. What
only a real closing can prove is that an invoice is billed to whom the customer
was when it was composed, so the spec has the API compose them: a customer on a
published monthly license, subscribed a period back, renamed between the two
boundaries. Nothing in the console starts a closing, so the spec asks for one
with `POST /billing/close-periods`, as the period-close job does on its own pass,
and polls until the period is due. It then checks the console against what the
API composed (the activation under the first name, the renewal under the second,
ready to bill and waiting in the handoff queue), marks the renewal paid with the
number of the accounting system, and finds it acknowledged in the queue under
that number. It skips itself on the 29th, 30th and 31st, when a month ago is not
a day. The stack runs the API with `docker/config/api.yaml`, which turns billing
on.

`billing-subscribe.stack.spec.ts` is about what a person does with billing from
the console, where the rules are the server's. A customer with no billing e-mail
and an instance on a published monthly license are set up through the API. The
console subscribes the instance with a start ten days back, sets the e-mail of
the customer from the dialog and the payment terms of the contract, and the spec
reads both back from the API; it then tries to delete the instance, which the API
refuses while it bills, and checks what the console says. A second test saves the
defaults of the organization, reads them back and puts them back, after the field
has refused 366 days in words and sent nothing (the API holds 0 to 365). A third
reports usage through the API and reads it in the usage history of the
entitlement: the counter from report to report, the export, and the notice that
offers the first day the API keeps when a period begins before its retention.
`billing-lifecycle.stack.spec.ts` is about the end of a subscription, where the
server decides what an invoice says. A customer, an instance on a published
monthly license and its subscription are set up through the API, and the customer
is renamed while the subscription bills. The console cancels it at once (the
immediate mode, with a reason), the spec reads the cancellation back from the API,
and follows the dialog to the final invoice: it is billed to the new name, while
the activation invoice, issued before the rename, keeps the old one. The tab
then reads as an ended subscription, with the two invoices.
`shared-scenarios.stack.spec.ts` plays the shared scenarios of
[`api/tests/scenarios`](../../api/tests/scenarios/README.md) a third time, after
the Go test (the handlers and a database it resets) and the console's unit suite
(the mock): against the real API behind Envoy, with the configuration of the
stack and a real token. It has no page: it uses Playwright's `request`, builds
the world of each scenario over REST, as the Go side does, and compares every
step with what the API is expected to answer (a deviation belongs to the mock
and is ignored). The reading of the files and the comparison are the unit
runner's, shared from `e2e/app/_support/shared-scenarios`. Nothing resets the
database between two scenarios, so `scenario-isolation.ts` renames what each
creates for the run (the README of the scenarios says how); `{startAtSoon}`
reads the clock of the host, and a scenario that needs it is skipped on the
29th to the 31st, as the Go test skips it. To make the API answer as it does in
the Go test, the runner turns the period-close and invoice-push jobs off through
a Compose override it writes in its temporary directory: a period then ends and
stays open until a spec calls `POST /billing/close-periods`. A scenario that
fails here and passes in Go is a finding about the gateway or the stack's
configuration, to report and not to hide. `SCENARIOS_DIR` points the spec at a
folder of drafts.

`stack-api.ts` holds what the specs of billing share: the address of the API, the
credentials of the first dev user, the sign-in of the console and the write of a
setup that has to be accepted, and `stack-billable.ts` the setup of a customer
and of an instance on a published license that sells a flat fee.

The runner removes its containers, volumes, network and temporary credentials
in `finally`; existing local stacks are independent. Failed traces/screenshots
are in `stack-test-results/`, the report in `stack-playwright-report/`.
`.github/workflows/app-stack.yml` runs a dedicated job on PRs touching these
boundaries, and every night at 03:30 UTC on `main`, half an hour after the
application suite's own nightly run; a red night files a `Nightly authenticated
stack run failed` issue, as that run does. `check:ci` does not run this
Docker/browser suite.

## Visual regression

`e2e/tests/visual-regression.spec.ts` opens stories by id and compares screenshots. To add a test, pick a stable story, wait for something visible, assert `toHaveScreenshot('<name>.png')`, run `pnpm run test:e2e:visual:update:linux` and commit the new baseline. The baselines are rendered on Linux because CI compares them there. [Integration tests](../docs/06-testing/integration-tests.md#visual-regression) has the details, including how a story id is built.

## Codegen

Playwright's code generator records a real flow, and gives you raw code to turn into a driver and a spec.

For Storybook:

```bash
pnpm run storybook
pnpm run test:e2e:codegen:storybook    # in a second terminal
```

For the application, `test:e2e:codegen:app` opens `http://127.0.0.1:3100` and starts no server. Run it against a dev server, since the suite's own server (a build) only exists while a run lasts. The server has the sign-in bypass but no mocks, because a spec installs them from the test: the page shows no data.

```bash
VITE_API_URL=/api VITE_LOCAL_AUTH=false VITE_E2E_BYPASS_AUTH=true VITE_E2E_MSW=true VITE_KAITEN_WEBHOOKS=true \
  pnpm exec vp dev --host 127.0.0.1 --port 3100
pnpm run test:e2e:codegen:app          # in a second terminal
```

To record against real data instead, start the whole stack with `task dev` from the repository root, and run `pnpm exec playwright codegen http://localhost:3000`.

The generated code is notes, not a spec. Before you commit:

- replace generated selectors with roles, labels, visible text or a deliberate `data-testid`;
- move repeated interactions into a driver in `_support/drivers`;
- move the data into a scenario and its model;
- assert what the user sees: URL, heading, toast, row, badge, error message;
- run the spec alone with `pnpm exec playwright test -c playwright.app.config.ts <path>`.

## When a run fails

Playwright keeps the trace, the screenshot and the video of a failed test and writes an HTML report to `playwright-report/`; `pnpm run test:e2e:report` opens it, and the trace attached to the failed test replays it step by step.

In CI, the workflow (`.github/workflows/app-e2e.yml`) uploads the report of a failed shard as an artifact, `playwright-app-report-shard-<n>` or `playwright-storybook-report-shard-<n>`. For a pull request from this repository it also builds a preview of the failed reports with `app/scripts/build-playwright-trace-preview.sh`, publishes it to GitHub Pages when the repository has Pages enabled, and comments on the pull request; without Pages, the comment says how to download the artifact. [CI/CD](../docs/07-deployment/ci-cd.md) describes the workflow.

Two runs of the Storybook suite on one machine share port 6006: run one at a time. A Storybook dev server can answer 504 "Outdated Optimize Dep" on the first request after its dependency cache changes; `openStorybookStory` makes up to three attempts, and a static build (`PLAYWRIGHT_STORYBOOK_STATIC=true`) avoids it.

## Writing specs with an AI assistant

[`AI_E2E_GUIDE.md`](./AI_E2E_GUIDE.md) holds ready-to-copy prompts and templates for an assistant that writes or completes an E2E spec, and for turning a manual flow into one. Give the assistant that guide, the exact target file, the business object, and whether it is an `e2e/app` spec or a Storybook one. Ask it to reuse `_support/` before it creates a helper, to keep mocks stateful for any create, update or delete, and to assert on the URL, the heading, the toast and the final visible state.

## Resources

- [Playwright documentation](https://playwright.dev/)
- [Mock Service Worker](https://mswjs.io/)
