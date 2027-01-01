# Integration tests

Three suites run the console in a browser, above the [unit tests](./unit-tests.md):

- the Storybook tests, where each story is a test, run by Vitest;
- the visual regression suite, which compares screenshots of stories, run by Playwright;
- the application E2E suite, which drives the real console with a mocked API, run by Playwright.

The layout of `e2e/` and the rules for writing an E2E spec are in [`app/e2e/README.md`](../../e2e/README.md). Every command below runs from `app/`, and the [testing overview](./README.md#before-you-run-anything) lists what to install first.

## Storybook tests

`pnpm run test:stories` runs the `storybook` project of the Vitest configuration in `app/vite.config.ts`. The Storybook Vitest addon turns each story that `.storybook/main.ts` finds (`src/**/*.stories.*`) into a test in headless Chromium, with a 1200 by 900 viewport. The test renders the story, then runs its `play` function if it has one. A story without `play` is a render smoke test.

A story file lives in a `stories/` folder beside the component it shows, for example `src/features/customers/components/stories/customer-table.stories.tsx`:

```tsx
// src/features/customers/components/stories/customer-table.stories.tsx (trimmed)
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import { storyCustomerRows } from '@/test-fixtures/storybook-fixtures';
import { CustomersTable } from '../customer-table';

const meta = {
  title: 'Features/Customers/CustomerTable',
  component: CustomersTable,
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs'],
} satisfies Meta<typeof CustomersTable>;

export default meta;
type Story = StoryObj<typeof CustomersTable>;

export const Default: Story = {
  render: () => (
    <StorybookRouter>
      <CustomersTable customers={storyCustomerRows} />
    </StorybookRouter>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByText('Acme Corp')).toBeVisible();
  },
};
```

What a story gets:

- `.storybook/preview.tsx` wraps every story in a fresh `QueryClient` (no retries, data never stale), an `I18nextProvider`, the `ThemeProvider` and a `TooltipProvider`, and adds a light and dark switch. A component that needs another context provides it in the story or in a local decorator.
- The API is answered by Mock Service Worker in the page, which the preview's loader enables (`.storybook/msw.ts`). See [the API of a story](#the-api-of-a-story).
- `src/test-fixtures/` holds what stories share: `StorybookRouter` (a router on a memory history), the shared handlers of `storybook-handlers.ts`, fixture data and the finders of visible elements in `storybook-test-utils.ts`. `route-history-test-support.tsx` is the history of the unit tests of a route dialog (`renderWithRouteHistory`, `createRouteHistory`), described in [unit tests](./unit-tests.md#write-a-test).
- A story you add is a test at once. A story coupled to the router, to forms, to queries or to the API runs too, with a `StorybookRouter` and the handlers of its API, and so do the ones that load the CEL editor. `storybookTestExclude` in `app/scripts/storybook-test-exclude.ts` lists the story files the runner never imports: Storybook still shows them, but none of them is a test. It is empty today. A file belongs there only when it cannot run in the runner at a reasonable cost, with a comment on its entry that says why and which [application spec](#application-e2e-e2eapp) covers the same behaviour; the list does not say that by itself. `scripts/storybook-test-exclude.test.ts` fails when an entry names a file that does not exist.
- Accessibility checks from `@storybook/addon-a11y` are set to `error` in `.storybook/preview.tsx`: an axe violation fails the story. A story with a known gap sets `parameters.a11y.test` to `'todo'`, with a comment saying which rule it breaks, and the violation then shows in the Storybook UI without failing the run. `e2e/app/accessibility/accessibility.spec.ts` checks the main screens with axe in the application suite.

### The API of a story

A component reads its data as in the app, through its queries, and the story declares what the API answers in `parameters.msw.handlers`, for the whole file in `meta` or for one story:

```tsx
// src/features/releases/components/stories/release-form.stories.tsx (trimmed)
import { handleListComponents } from '@/api-client/msw.gen';
import { onePage } from '@/test-fixtures/storybook-handlers';

const releaseFormHandlers = () => [
  handleListComponents(onePage(mockComponents)),
  // …and the GraphQL overview the form reads
];

const meta = {
  title: 'Features/Releases/ReleaseForm',
  component: ReleaseForm,
  parameters: { msw: { handlers: releaseFormHandlers() } },
} satisfies Meta<typeof ReleaseForm>;
```

- A REST endpoint takes its generated handler from `@/api-client/msw.gen`, whose body has the type of the operation's response. `onePage(items)` is the body of a list that fits on one page.
- GraphQL goes through `graphqlOperationHandler` from `@/e2e/msw/handler-factory`, keyed by operation name, and refuses the three documents of billing whole to a request whose token lacks a scope they need (see [unit tests](./unit-tests.md)); `metadataFieldsHandler(...)` (`src/test-fixtures/storybook-handlers.ts`) serves the active metadata fields of each resource type, none by default.
- A request to `/api/` that no handler answers fails with a network error, and a console error names it: the story shows the error state its component has for an API that is down. It never reaches the Storybook server or a running stack. The defaults are the billing capabilities, answered with billing off because the app shell reads them, and the three GraphQL documents of billing that screens send once it is on (`GetInstancesBilling`, `GetLicensesWithPrices`, `GetCatalogPrices`), answered with a page with nothing in it (`emptyBillingDocuments` of `e2e/app/_support/model/graphql-operations.ts`): a story that needs billing on declares `handleGetBillingCapabilities` itself, with a profile of `e2e/app/_support/model/billing-capabilities.ts`, and one that is about the subscriptions or the prices declares their documents too.
- A refusal a story mocks follows the same rule as in the unit tests: a code and a status the API answers, or a `Test.` code (see [problem codes](./problem-codes.md)). The preview's `afterEach` fails the story otherwise.
- The data arrives after the first render: a `play` function waits for it with `findBy*`, as it would for any data loaded over the network.
- The handlers belong to the page, not to a story: a docs page that renders several stories at once serves them all with the last one's.
- Mock Service Worker patches `fetch` and `XMLHttpRequest` in the page (`createPageNetwork`, `src/e2e/msw/page-network.ts`, over `msw/experimental`), with no service worker: a service worker would also route every module the Storybook tests import through a round trip to the page, and some of those imports failed under that load.
- `StorybookRouter`'s `seed` fills the cache with what no request answers in Storybook: whether webhooks are served, which only Kaiten Cloud's saas-api answers, and the billing capabilities the side navigation reads, which a story that shows the Invoices entry, or the add-ons and the vouchers of the Catalog section, seeds with a profile of `billingCapabilitiesProfiles` (`side-nav.stories.tsx`).

In App CI, the `stories` job runs the suite after a throwaway pass that fills Vite's dependency-optimizer cache: on a cold cache the browser runner reloads in the middle of a run and drops stories. It then runs the project in three shards, each retried once. A local run has a warm cache after its first pass; if the first one fails with "Cannot connect to the iframe" or "Failed to fetch dynamically imported module", run it again.

## Visual regression

`e2e/tests/visual-regression.spec.ts` is the one spec of `playwright.config.ts`. With `_storybook-helpers.ts`, it opens stories by id in Storybook's iframe and compares screenshots of the page with the baselines committed in `e2e/tests/visual-regression.spec.ts-snapshots/chromium/`. The comparison tolerates 0.1% of differing pixels (`maxDiffPixelRatio`).

- **Story ids.** An id is the story title in lower case with `/` turned into `-`, then `--` and the export name in kebab case: `Features/Customers/CustomerTable` and `Default` give `features-customers-customertable--default`. Renaming a story's title or export breaks its screenshot test.
- **Running it.** Outside CI, the whole file is skipped unless `VISUAL_TESTS=true`, so a bare `pnpm run test:e2e` runs no test on your machine. `VISUAL_TESTS=true pnpm run test:e2e` builds a static Storybook and serves it on port 6006 with `python3 -m http.server`: it needs `python3` and a free port 6006.
- **Baselines.** CI compares against baselines rendered on Linux, inside the Playwright Docker image, so the pixels match. `pnpm run test:e2e:visual:update:linux` rewrites them the same way; it needs a running Docker daemon, and runs from `app/` or from the repository root. Commit the changed PNGs with the change that caused them, and look at the difference first.
- **Adding a test.** Pick a story that is stable, open it with `openStory(page, '<story-id>')`, wait for something visible, assert `toHaveScreenshot('<name>.png')`, then run the update script and commit the new baseline.

## Application E2E (`e2e/app`)

The application suite runs the real console in Chromium with the sign-in bypassed and the API served by mocks. It checks what neither a unit test nor a story can: routes, dialogs driven by the URL, create, update and delete flows, the refresh of a list after a mutation, server errors, accessibility, i18n and a mobile viewport.

`pnpm run test:e2e:app` reads `playwright.app.config.ts`, which builds the app and serves the **production build**:

```bash
VITE_API_URL=/api VITE_LOCAL_AUTH=false VITE_E2E_BYPASS_AUTH=true VITE_E2E_MSW=true VITE_KAITEN_WEBHOOKS=true \
  VITE_KAITEN_PLATFORM_API_URL=https://kaiten-cloud.test/api VITE_KAITEN_PLATFORM_FLAGS_TOKEN= \
  VITE_KAITEN_PLATFORM_PUBLISHABLE_KEY=pk_mockKaitenCloudConsolePlanAndUsageCatalogue \
  pnpm exec vp build --outDir dist-e2e --emptyOutDir
pnpm exec vp preview --outDir dist-e2e --host 127.0.0.1 --port 3100 --strictPort
```

The build goes to `dist-e2e/` (`dist-e2e-<port>/` when `E2E_APP_PORT` moves the suite, so that two suites never share a folder), so a `dist/` you built yourself is left alone. A production build is why the suite is fast: a page is a handful of bundled chunks, where the dev server transforms and serves each source module on a request of its own, which made a navigation cost seconds. `E2E_COVERAGE=true` (`test:e2e:coverage:app`) is the exception and runs `vp dev` instead with the same variables, because V8 coverage maps back to the sources through the dev server's source maps. Three things follow from serving a build:

- the logger writes to the console and calls the tracking hook `window.__KAITEN_E2E_TRACK__` only in development and in a build made with `VITE_E2E_MSW=true` (`src/lib/logger.ts`): the specs that read console warnings or tracked events (`assertions/tracking.ts`) rely on it, and a production build made without that variable contains none of that code;
- React's StrictMode doubles effects in development only, so this suite no longer exercises it: the dev mock bootstrap smoke (`test:e2e:dev-mock`), which serves the app in development, still does, and so do the unit tests that render under `StrictMode`;
- a spec that read a result without waiting for it passed against the slow dev server and fails here, where the page is quick: poll (`expect.poll`, `toPass`), and arm a wait before the action that triggers it, not before `goto`.

Locally, the suite needs the installed dependencies, the generated client, Chromium and a free port 3100 (`E2E_APP_PORT` picks another one; a spec reads the address from the `baseURL` fixture and never writes it). It refuses to reuse a server that already runs there (`reuseExistingServer: false`). It needs no backend, no Docker and no Clerk key: `VITE_LOCAL_AUTH=false` prevents a local setting from selecting the sign-in gate, `VITE_E2E_BYPASS_AUTH=true` renders the console without signing in, and `VITE_E2E_MSW=true` serves the API from the mocks below. The server also disables dev mocks and clears the token of the platform flag service, so that the flags come from the mocks; its platform URL and publishable key name the Kaiten Cloud the mocks stand for (`.test` resolves nowhere), whose public surface the Plan & usage page reads through Kaiten's React SDK. A build whose whole API is mocked reads neither the AI flags nor the webhooks from that URL (`MOCKED_API` in `src/lib/feature-flag-source.ts`, `webhooksCanBeServed`). A test has 45 seconds: most take about two, and the slowest, an Axe scan of both themes, can take 30 on a busy machine. The coverage run, on the dev server, has 60.

Run one folder or file with the app config:

```bash
pnpm exec playwright test -c playwright.app.config.ts e2e/app/customers
pnpm exec playwright test -c playwright.app.config.ts e2e/app/customers/customers.read.spec.ts --headed
```

`test:e2e:ui`, `test:e2e:headed`, `test:e2e:debug`, `test:e2e:report` and `test:e2e:all` use the default config, `playwright.config.ts`, which is the Storybook suite. To debug an application spec, pass `-c playwright.app.config.ts` and `--ui`, `--headed` or `--debug` to `pnpm exec playwright test` as above.

A failed test keeps its trace, screenshot and video, and Playwright writes an HTML report to `playwright-report/`; `pnpm run test:e2e:report` opens the last one. CI runs the suite in six shards (each builds the app itself first), retries a failure once and uploads the report of a failed shard. [CI/CD](../07-deployment/ci-cd.md) describes the workflow.

## Uncaught page errors

The shared fixture listens to the `pageerror` event of the page, which Playwright emits for an exception that nothing caught and for a promise rejected with nobody to handle it. Once the spec has run, the test fails if the page raised one, and prints its stack. A screen can look right while the console throws behind it, so a spec whose assertions all hold is not enough.

Fix the cause. If the error is the console's own, a known defect that is not fixed yet, list it in `KNOWN_PAGE_ERRORS` of `e2e/app/_support/page-errors.ts`: a pattern that matches its message, and a line that says what raises it and why it stays. The suite then stays green and the error stays written down. Never list an error of a spec or of its mocks: fix it where it is. Remove the entry when the defect is fixed.

## Network mocks (MSW)

The application suite serves the API with [Mock Service Worker](https://mswjs.io/), which runs inside the page. The mocked state lives in models the specs create, and the browser rebuilds them.

1. A spec builds a model from a scenario factory, for example `createCustomersListModel()` in `e2e/app/customers/customers.scenarios.ts`, and calls the installer of its area, `installCustomerAppMocks(page, model)`.
2. The installer calls `installMswMocks(page, 'customers', model)` (`e2e/app/_support/mocks/install-app-mocks.ts`). It adds an init script that stores the model's serialised state under a slot of `window.__KAITEN_E2E_MSW__` and in `sessionStorage`, before the page's own scripts run.
3. `src/main.tsx` sees `VITE_E2E_MSW=true` and that object, imports `src/e2e/msw/browser.ts` and starts the worker before it renders. The worker script, `/mockServiceWorker.js`, comes from the installed `msw` package: the `msw/vite` plugin of `app/vite.config.ts` serves it, so it cannot fall behind an upgrade. The canonical `E2EMswConfig` in `e2e/app/_support/contracts/msw-slots.ts` lists serialized slots. Each slot rebuilds its model with `fromSerialized`; its object-specific `*-handlers.ts` set handles transport. Its REST handlers are the ones generated from the OpenAPI contract (`@/api-client/msw.gen`), given a resolver that reads the model: a path or a param that the contract renames breaks the type check, not a spec at run time. The bootstrap owns registration order and puts explicit fallbacks after installed owners.
4. A mutation changes the model in the browser; `src/e2e/msw/persistence.ts` writes it back to `sessionStorage`, so a reload in the same tab keeps the change. The next test gets a fresh browser context, hence fresh state.
5. An API request that no declared handler matches ends in a network error naming the request. The shared Playwright fixture fails the test: install the slot the page needs. It fails it too for a refusal whose problem code or status the API does not answer ([problem codes](./problem-codes.md)), and for an exception that nothing caught in the page ([uncaught page errors](#uncaught-page-errors)).

The model classes in `e2e/app/_support/model/` are plain TypeScript with no Playwright import, because both the specs and `src/e2e/msw/` import them. Most of them validate their seed against the generated Zod schemas (`e2e/app/_support/contracts/openapi-contract.ts`), and `pnpm run check:e2e-contracts` instantiates the scenario factories to catch a seed that no longer matches the API contract.

MSW is the only mock implementation. Firefox and WebKit block service workers
and use `src/e2e/msw/page-network.ts`, which executes the same MSW handlers inside
the page. This fallback intercepts fetch/XHR, not notification EventSource streams;
SSE authentication is verified by the real-stack suite.

Two other switches start the same worker outside the suite, see [environments](../07-deployment/environments.md). `VITE_MOCK_API=true` (`pnpm run dev:mock`) installs every slot, for work on the interface without the stack. Its slots come from the same models, but not from the scenarios: each is seeded from one world of records that all the areas share (`src/e2e/msw/dev-world/`), so that a link from one area leads to a record the other one serves. A unit test, `src/__tests__/dev-world.test.ts`, builds the world through the models, which check each seed against the contract, and checks that every reference between areas resolves. `VITE_MOCK_NOTIFICATIONS=true` serves only the notifications endpoints from mocks while everything else reaches the real API.

Full application E2E is strict: an API request without a declared model or
explicit shell fallback produces a named network error and fails the test.
Dev-world requests warn and pass through; partial notifications preserve the
real API and flags. Read-only integration stubs are explicit MSW slots in E2E.
The [mock policy](../../e2e/README.md#mock-policy) and transport contract specs
describe the owners, fallbacks and reload checks.

Installed together, the slots answer for what they own: a slot's stubs for another area's resources are fallbacks, which answer only when no installed slot owns the resource.

## Related pages

- [`app/e2e/README.md`](../../e2e/README.md): the layout of `e2e/`, the writing rules, how to add a mock slot, codegen.
- [Coverage](./coverage.md): collecting coverage from the unit tests and from the application suite.
- [Scripts](../00-getting-started/scripts.md): every `test:*` script.
