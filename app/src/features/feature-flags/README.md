# Feature flags

Detail pages compose `DetailEntityLayout.Top`, Body, Tabs and Content from the
generic functional; business tab URLs and labels remain feature-local.

The feature flags screens manage the flags that products evaluate through Kaiten. A user lists the flags of the organization, filters them, switches one on or off, creates a flag, and edits its variants, its default strategy and its targeting rules. The detail page shows a flag as configured and previews an evaluation against a context the user writes.

A flag has a type (`boolean`, `string`, `number` or `object`), a list of variants (named values of that type), a default strategy and an ordered list of targeting rules written in CEL. The API evaluates flags for products through its OFREP endpoints (`/ofrep/v1/evaluate/flags`); this feature only edits flags and previews the result.

The console also gates some of its own features on flags (today `demo-sandbox`), through `app/src/lib/feature-flags.ts`. Unless both `VITE_KAITEN_PLATFORM_API_URL` and `VITE_KAITEN_PLATFORM_FLAGS_TOKEN` are set (see `app/.env.example`), local, development and e2e builds evaluate them against the API's own OFREP endpoint (Mock Service Worker answers it in e2e), which serves the catalog this feature edits. A flag saved here can then gate a console feature, and the console re-reads its flags after every successful mutation, including the ones made from these screens. When both variables are set, it reads the service they name instead and does not refresh. A deployed build that does not set both evaluates nothing, and every such flag is off.

The variants editor, the targeting editor and the rollout controls are folders of this feature (`variants/`, `targeting/`, `rollout/`), documented below. They are private to the feature.

## Routes

| Path                                                                 | Route file                                                                                       |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `/feature-flags` (search `view`: `list`, `table` or `calendar`, default `table`; table/list `range` and `signal`; calendar `state`: `running`, `scheduled` or `complete`) | `app/src/routes/feature-flags/index.tsx`                                                         |
| `/feature-flags/new`                                                 | `app/src/routes/feature-flags/new/index.tsx`                                                     |
| `/feature-flags/$featureFlagSlug` (Overview tab)                     | `app/src/routes/feature-flags/$featureFlagSlug/route.tsx` (layout) and `index.tsx`               |
| `/feature-flags/$featureFlagSlug?mode=configure`                     | the same layout, which renders the configure page (variants, default strategy, targeting rules) instead of the detail page |
| `/feature-flags/$featureFlagSlug/link-feature`                       | `app/src/routes/feature-flags/$featureFlagSlug/link-feature.tsx`, the Overview tab drawn again with `LinkToFeatureDialog` over it (see [dialog via route](../../../docs/03-patterns/dialog-via-route.md#the-dialog-route-renders-the-page)) |
| `/feature-flags/$featureFlagSlug/variants`                           | `app/src/routes/feature-flags/$featureFlagSlug/variants.tsx`                                     |
| `/feature-flags/$featureFlagSlug/targeting`                          | `app/src/routes/feature-flags/$featureFlagSlug/targeting.tsx`                                    |
| `/feature-flags/$featureFlagSlug/evaluation`                         | `app/src/routes/feature-flags/$featureFlagSlug/evaluation.tsx`                                   |
| `/feature-flags/$featureFlagSlug/audit-trail`                        | `app/src/routes/feature-flags/$featureFlagSlug/audit-trail.tsx`, which redirects to the Overview |

The detail layout loads the flag in `beforeLoad` and in `loader`, and sets the breadcrumb title to the flag name. `mode` accepts only `configure`. The API cannot filter audit events by flag, so a flag has no audit tab. The URL still resolves.

## Structure

```txt
app/src/features/feature-flags/
├── components/
│   ├── feature-flags-page-content.tsx   # the /feature-flags page: header, stats cards, list
│   ├── feature-flag-list.tsx            # toolbar, filters, table or list switch
│   ├── feature-flag-table.tsx           # table view
│   ├── feature-flag-card.tsx            # list view: one card per flag, with the enable switch
│   ├── feature-flag-stats-cards.tsx     # counts that narrow the list by signal
│   ├── variant-display.tsx              # variant badges for table cells
│   ├── flag-rule-ladder.tsx             # ordered outcomes and the default
│   ├── flag-period-control.tsx           # the period and its real audit window
│   ├── flag-card-details.tsx             # inline rule, variant and voucher reading
│   ├── try-it-dialog.tsx                # evaluates a flag for a context
│   ├── feature-flag-configure-page.tsx  # the form in edit mode: variants, default strategy, rules
│   ├── feature-flag-detail/             # detail layout, shared context, the four tabs, the in-place editors of the Overview, the card of the Feature the flag serves and its unlink
│   ├── link-to-feature/                 # the dialog that links the flag to a Feature
│   ├── feature-flag-form/               # create stepper, configure tabs, one form per step
│   │   └── default-variant/             # default strategy and codegen fallback
│   ├── __tests__/, stories/
│   └── index.ts
├── hooks/       # form, toggle and field-save hooks; hooks that read the stores
├── queries/     # query options and cache helpers
├── schemas/     # form schema and one schema per step
├── store/       # TanStack Store factories for local UI state
├── types/       # form value and prop types
├── utils/       # `featureFlagFormOpts`, shared by the form and its steps
├── rollout/     # date/percentage controls
├── targeting/   # targeting rules list, dialog and CEL field
├── variants/    # variants list and variant form
└── index.ts     # what routes import
```

The stores hold local UI state: whether the Try it dialog of a card is open (`store/feature-flag-card-store.ts`), the JSON text of that dialog (`store/feature-flag-try-it-dialog-store.ts`) and the state of the default strategy section of the form (`store/default-variant-config-store.ts`). Each has a hook in `hooks/`.

Each submodule follows the same layout, keeping only the folders it needs:

- `variants/`: `components/`, `schemas/`, `types/`.
- `targeting/`: `components/`, `hooks/` (`targeting/hooks/use-targeting-editor-support.ts`), `queries/`, `schemas/`, `types/`, `utils/`.
- `rollout/`: `components/`, `logic/` (distribution editing).

Text uses the `Pages.FeatureFlags.*` keys, plus `Features.Targeting.*` and `Features.Variants.*` for the submodules. See [i18n](../../../docs/02-conventions/i18n.md).

## Data

- **Serving.** Conditional rules and the default have separate outcome text. A zero-positive-weight rule is skipped; an empty default answers no variant. Disabled flags ignore voucher serving when reporting unused variants. Voucher dates are UTC calendar dates, without a clock time.
- **List.** `featureFlagsQueryOptions` is `allFeatureFlagsOptions()` from `app/src/lib/api/all-pages-query-options.ts`: the query key of the generated `getFeatureFlagsOptions()`, with a `queryFn` that walks every page. The route loader calls `ensureQueryData` on it.
- **Detail.** `featureFlagQueryOptions(featureFlagSlug)` is the generated `getFeatureFlagOptions`. The detail layout reads it in `beforeLoad` and `loader` and with `useSuspenseQuery`.
- **Mutations.** `createFeatureFlagMutation` comes from `@/api-client/@tanstack/react-query.gen`. The update endpoint is a full `PUT`: the switch on a card, the fields edited in place on the detail page (`useSaveFeatureFlagFields`) and the configure form each go through `saveFeatureFlagOnFresh` (`queries/feature-flag-save.ts`), which reads the flag again and puts only what was changed on top of it, so a switch flipped from the list does not take back the rules another tab saved. The metadata is merged key by key (a beta stage set in place does not take back an owner or a codegen fallback written elsewhere meanwhile) (see [forms](../../../docs/03-patterns/forms.md#updating-an-object-the-api-replaces-as-a-whole)). `evaluateFlagMutation` (`POST /ofrep/v1/evaluate/flags/{key}`, where the key is the flag slug) backs the Try it dialog.
- **Targeting support.** `getTargetingContextOptions` (`GET /feature-flags/targeting/context`), `lintTargetingRule` (`POST /feature-flags/targeting/lint`) and `testTargetingRule` (`POST /feature-flags/targeting/test`) serve the CEL editor. The Test dialog also reads `allInstancesOptions()` once it opens.
- **Cache.** After an update, `mergeFeatureFlagIntoCache` writes the saved flag into the cached list (it replaces the flag, or puts it first when it is absent) and into the flag's detail entry. When the slug changed, it removes the detail entry of the old slug. `revalidateFeatureFlagsListQuery` then invalidates the list and swallows the error. A creation only revalidates the list.
- **Not used.** The feature has no GraphQL document. The API also exposes `DELETE /feature-flags/{featureFlagSlug}`, which no screen calls.

## Behaviour

### Rollout calendar

The Calendar view reads only the flags already loaded by the list. It shows every
dated targeting rule and dated default rollout, ordered by time state, with
global state counts that filter through the URL. The name search and quick filters
narrow the flags; neither they nor a state count change the time axis. The clock
is read once on mount and can be supplied with `now`; day differences and axis
dates use UTC. Bars have focusable details, also available on hover and as an
accessible description. On a narrow screen, only the axis scrolls horizontally.

The share describes the end variant's targeting-key share, not an instance count
or a CEL evaluation. Before the start everyone receives the start variant; after
the end everyone receives the end variant, even if the ramp ends below 100%.
Both boundary instants are running. Disabled flags retain their time state but
their targeting ramps are muted and carry no active share. A disabled flag still
evaluates its default rollout, which the calendar identifies explicitly. The next-30-days list excludes
disabled flags; fixed splits are listed separately because they have no dates.
The agenda and fixed splits follow the flag filters, independently of the state count.
The calendar shows only its temporal counts: period and column controls, and the
`range` and `signal` parameters, belong to the table and list views. Conversely,
`state` is discarded outside the calendar.
There is no historical replay: this reads the current configuration only.

The view and its tests are in `components/rollout-calendar/`. The date arithmetic
and the reading of the dated rollouts are in `@/domains/flag-signals`, which the dashboard reads too.

### Scopes

The API requires `read:feature_flags` to list, read and evaluate flags and to read the targeting context, and `write:feature_flags` to create, update and delete flags and to lint and test a rule. No component of the feature checks scopes, so a screen stays visible when the token lacks one. The API's refusal then appears as follows:

- A toast, with the API's message, for the enable switch of a card, each value edited in place on the detail page (which also restores the previous value) and the form submission. The in-place editors are not gated by a scope, as the configure form never was.
- Inline in the Try it dialog, for an evaluation.
- The restricted-access state of the route error component, with the API's message, when the list or a flag fails to load.
- Nowhere, for the editor's CEL requests. A rule that cannot be linted does not block a save, and the Test dialog of the editor shows neither a message nor a result when its request fails.

### List page

- The default view is the table. `?view=list` shows one card per flag. The switch in the toolbar replaces the search parameter, so it adds no history entry.
- The filters run in the browser: a name search, a type filter, an enabled or disabled filter, and `?signal=`. Toggle counts in `FilterTableLayout.Controls` cover every flag, regardless of search and the other filters. The same predicates count and narrow the rows: rollouts running, to clean up (a completed targeting rollout or an unused variant), no recorded evaluations, disabled, no rule and granted by a voucher. A zero count is disabled unless pressed. Counts that need an unavailable read are absent.
- The table shows the name and slug, type, status, variants, an ordered rule ladder followed by the default, signals and optional evaluations. All headers sort; attention descending is the default, with name ties. Evaluation bars are relative to the busiest flag of the complete catalogue. Zero reads “None since” the audit-window start; an unknown count stays blank. The header explains once that recorded figures are floors. The column chooser remembers visibility for `feature-flags`; metadata, opened in a JSON dialog, is hidden by default. A row still opens the detail page.
- A card shows the name, an enable switch, the type, the slug, the variant and rule counts, and three buttons: Try it, View and Configure (`?mode=configure`, the variants, default strategy and rules). The switch asks for confirmation first, because it changes the flag for every evaluation. On confirmation it sends the flag with `enabled` flipped, then shows a success or an error toast. The table has no switch.
- Cards add the same rule ladder, signals and evaluations, plus their own disclosure button (`aria-expanded`). Enter and Space open an inline reading: expressions in rule order, each variant's value and which rules/default/ACTIVE vouchers can serve it, and the granting vouchers' stored status, dates and redemption count. A voucher is not a redemption window; an unknown or disabled grant is explained. Without a voucher reading that block is absent.
- In the list view, an empty organization shows an empty-state text, and filters that exclude every flag show "no results".

#### Optional activity and voucher reads

The calendar disables both optional reads; returning to the table or list enables
them again with the same shared query keys.

`useFlagEvaluations(range, { enabled })` defaults to enabled and shares `dashboardSummaryQueryOptions(range)` with the dashboard and Instances. It requires all three summary scopes through `useDashboardSummaryAccess`, sends no request without them, never retries a refusal and returns pending, unavailable or ready. Changing the period keeps the previous figures while loading; the reading's window says which period they belong to. A failed refresh of the same period keeps its successful figures. An unavailable summary removes evaluations, their sort and the recorded-zero count. A session allowed to read it keeps the period control so another period can recover the figures.

`?range=7d|30d|90d` chooses the window; `30d` is omitted. Invalid `view`, `range` or `signal` values fall back independently to table, thirty days or no signal, preserving the valid search fields. The period's segmented control sits in the search toolbar's trailing slot. Search yields width before the intrinsic-sized controls wrap; switching views keeps the toolbar and primary action in place. Each choice describes its cached audit-window start, with shortened retention when relevant, or the last N days until that window is known. It never fetches an unused period for its tooltip.

The voucher catalogue is shared through `vouchersQueryOptions` and `useVouchers()` of `@/domains/billing`, across every page, gated by billing and `read:vouchers`. A refusal or failure silently removes voucher signals, their count and the detail block. Unused variants mean none of the rules, default or known ACTIVE vouchers serves them; unavailable grants cannot establish global non-use.

`logic/flag-signals.ts` of `@/domains/flag-signals` owns each named predicate and its weight. A disabled flag retains only configuration signals. The highest weight plus a hundredth per additional signal decides rank. Each affected rule or valid ACTIVE voucher contributes separately; badges group the categories and filter counts count a flag only once. A license-version signal is a reading of the CEL text naming `__kaiten.license.slug`, not a parse or an evaluation; `familySlug` is the stable key.

### Detail page

- The header renames the flag inline (`EditableTitle`). Badges show the status and the type. Try it opens the evaluation dialog, Configure opens the configure page of the variants, the default strategy and the rules.
- Four stat cards show the number of variants, the number of targeting rules (and how many of them are rollouts), the number of evaluations tried in this session and the default strategy.
- **Overview.** From `xl`, the Feature card and the Beta card stack in the third column, beside the general card and the two cards under it, the default strategy and the metadata; on a narrower screen the cards follow each other: general, Feature, Beta, then those two. The general card (`feature-flag-general-card.tsx`) shows the name, the description, the type, the event name, the slug, the status and the owner, read from `metadata.owner`. The name, the description (emptied, it is `null`) and the status (a list saved at the first click, which says it applies to every evaluation at once) are edited in place with [`@/functionals/inline-edit`](../../functionals/inline-edit/README.md); the type, the slug, the event name and the owner are read only. The Beta card (`feature-flag-beta-card.tsx`) edits in place `metadata.stage` ("Not a beta" removes the key; a stage of the organization's own is shown as written and kept until another is chosen) and, at `public_beta` and `open_beta`, `metadata.title` and `metadata.description` (emptied, the key is removed). Each value is saved alone by `useSaveFeatureFlagFields`, which toasts nothing: the editor confirms with "Change saved" and an Undo, or shows the API's reason and puts the value back. A created and updated block shows only when the payload carries `created_at` or `updated_at`; the API does not return them. A card shows the default strategy: the variant, the start and end of a date rollout, or the distribution with a total badge that is styled as an error when it is not 100. Another card shows the metadata as JSON. The Feature card (`feature-flag-feature-card.tsx`) shows the Feature the flag serves (see The Feature of a flag below).
- **The Feature of a flag.** The card names the Feature the flag serves, as a link to its page with the badge of its stage, or says in a muted sentence that the flag releases none: a flag serves one Feature at a time. It is the `LinkedFeatures` of [`@/domains/feature-catalog`](../../domains/feature-catalog/README.md), narrowed by the flag's slug, so it needs the scope of listing Features: without it the card says so, asks for nothing and offers nothing, and a read that fails stays in the card with a Retry.
  - Beside the stage, the role the Feature gives the flag, read from the Feature's links (`useFlagLinkOfFeature`), is edited in place for a session that may write a Feature (`useFeatureWriteAccess`) and is text otherwise. A refused role can show that the flag now serves another Feature, or none: the row goes away with its editor, and the card's content, a group named Feature, takes the focus (`useKeepFocus` of `@/hooks/use-keep-focus`).
  - "Unlink", on the line of the name, asks for a confirmation (`UnlinkFromFeatureDialog`), held by the card, which nothing closes while its request is out. Once unlinked, the focus goes to the link that offers another Feature, when it is drawn.
  - A flag that serves no Feature offers, to a session that may write, "Link to a feature": a link to the `link-feature` route, drawn without reading every Feature first. There is no action that moves a flag from one Feature to another.
  - `LinkToFeatureDialog` picks a Feature that is not archived, by its name with its stage, and an optional role. It is the `LinkToFeatureFormDialog` of the [domain](../../domains/feature-catalog/README.md) with the words of this page and its request. It reads what it offers itself, so that its address opens too: a flag that already serves a Feature is told which, and with no Feature to offer it says why (the organization has none, or every one is archived), with nothing to send and nothing that asks to choose. A session that may not link is told so and the dialog is left (`useLeaveRestrictedDialog`). A Feature deleted meanwhile is refused on the Feature field, and a role the API refuses on the role field; any other refusal is shown above the buttons. A refusal is worded by the console when it has words for it. The Feature chosen keeps its name in the picker and in what is said of it when the list, read again, no longer holds it.

  No screen deletes a flag yet; the one that does calls `invalidateFeaturesOfDeletedObject(queryClient, { flag })` so that the Features it was linked to read their links again.
- **Variants.** A table of the variants with their name, description and value, and a column that says how the default strategy uses each one: a "default" badge, its percentage, or a "date based" badge.
- **Targeting.** The rules in order, each with its name, type, CEL rule and outcome. A closing block names the default strategy that applies when no rule matches.
- **Evaluation** (the tab is labelled "Try it history"). A table of the evaluations tried from the Try it dialog (context, variant, reason, value) and a card with session counters.
- The four tabs read one context, `FeatureFlagDetailContext`, that the layout builds with `useFeatureFlagDetailContextValue`.

### Try it

- The dialog takes a JSON evaluation context. The default is `{"targetingKey": "user-123"}`. Invalid JSON, or a context without `targetingKey`, shows an inline error and sends nothing.
- The result shows the reason, the value, the variant and the metadata. An API error shows inline, through `getApiErrorMessage`.
- On the detail page, each successful run adds a sample to the Evaluation tab. The page keeps the last ten in memory, and a reload clears them. From a card, the dialog records nothing.
- A disabled flag evaluates no targeting rule. The API resolves its default strategy and answers with reason `DISABLED` (`api/internal/modules/featureflags/evaluator/evaluator.go`).

### Create and configure form

- One TanStack Form instance holds the whole flag, in four steps: Basic Information, Variants Configuration, Default Variant and Targeting Rules. `featureFlagFormSchema` extends the generated `zFeatureFlagWritable`, and each step validates with a `.pick()` of it (`step1Schema` to `step4Schema`). See [forms](../../../docs/03-patterns/forms.md).
- **Create** (`/feature-flags/new`) is a guided stepper (`FeatureFlagCreateStepper`). Next stays disabled until the schema of the current step passes, and a tooltip on the disabled button lists what is missing. Back and the step bar return to any step already reached. The last step ends in the submit button, whose tooltip lists what blocks it. The header holds the enabled switch and Cancel. A success returns to `/feature-flags` with a toast.
- **Configure** (`?mode=configure`) shows the Variants Configuration, Default Variant and Targeting Rules steps as free tabs, with the submit button in the header. The Basic Information step and the enabled switch are not there: the name, description, status and beta stage are edited in place on the detail page, and the type and the slug do not change. The submit button stays disabled until the form is valid and changed, and its tooltip lists the blockers. A success opens the detail page of the flag. Cancel returns to the detail page.
- Typing in the name field of a new flag overwrites the slug with `generateSlug(name)` from `@/functionals/slug`. The slug field stays editable. The schema only requires a non-empty slug; the blockers tooltip also names a slug that is not 2 to 100 characters of lowercase letters, digits and hyphens, starting and ending with a letter or digit.
- The type of an existing flag does not change. In create mode, changing it while the form holds variants or targeting rules opens a confirmation. Confirming resets the variants, the default strategy and the targeting rules, and drops `metadata.fallback_value`. Cancelling restores the previous type.
- The form has no field for `event_name`, and edits three things in `metadata`: `fallback_value` (below), the beta stage, and the copy shown to customers. A new flag sends an empty `event_name`; an update leaves `event_name` and the metadata keys it did not change as the API holds them.
- **Beta.** A second card of the Basic Information step of a new flag (`BetaStageCard`, and the reading of the stage in `@/domains/flag-signals` (`logic/beta-stage.ts`), which the page of a Feature that is linked to a flag reads too; on an existing flag, the Beta card of the Overview tab, in place) sets `metadata.stage` to `private_beta`, `public_beta` or `open_beta`; "Not a beta", the default, removes the key. At `public_beta` and `open_beta`, the stages a customer may see in a list of betas, it also edits `metadata.title` and `metadata.description`, and removes a key that is emptied. Leaving a beta keeps the copy. The stage is a convention, returned with every evaluation and read by no rule: the targeting rules still decide who gets the feature, and the card says so. A `stage` outside the three is the organization's own: the card names it, offers no option for it, and leaves it until another stage is chosen. The console's Beta features page reads the same three keys off its platform flags ([settings](../settings/README.md)).
- A failed submission shows `getApiErrorMessage` in a toast and leaves the form as it is.

### Default strategy and codegen fallback

The Default Variant step (`components/feature-flag-form/default-variant/`) sets what the flag returns when no targeting rule matches.

- The strategy is one of `basic` (one variant, labelled "Simple Variant"), `rollout_date` and `rollout_percentage`. Switching strategy resets its value to the first variant.
- For `basic`, a flag with a single variant selects it automatically. If the selected variant is removed or renamed away, the selection moves to the first variant, or to nothing when no variant is left.
- A second card sets the codegen fallback, stored in `metadata.fallback_value`. It is used by generated code only, not by evaluation: the OpenFeature manifest of the API (`GET /openfeature/v0/manifest`) lists the flags that have one. The card is on by default: opening the step on a flag that has variants and no fallback copies the value of the selected variant (the first variant, for a rollout strategy) into `metadata.fallback_value`. Its switch removes the key. The value field accepts JSON and falls back to a plain string.

## Variants

`variants/` edits the variants of a flag.

- `VariantList` is a controlled component: the parent owns the array and receives every change through `onChange`, so it has no store. Its props are `variants`, `type` and `onChange`, plus an optional `disabled`. See [state management](../../../docs/03-patterns/state-management.md). The form wires it as follows:

```tsx
// app/src/features/feature-flags/components/feature-flag-form/variants-form.tsx (abridged)
import type { Variant } from '@/api-client';
import { VariantList } from '../../variants';

<form.AppField name="variants">
  {(field: any) => (
    <VariantList
      variants={field.state.value || []}
      type={variantType as 'boolean' | 'string' | 'number' | 'object'}
      onChange={(variants: Variant[]) => {
        field.handleChange([...variants]);
      }}
    />
  )}
</form.AppField>;
```

- Each variant is an accordion item with a name, a description and a value. The value field follows the flag type: a disabled true or false select for `boolean`, a text field for `string`, a number field for `number` and a JSON editor for `object`. An `object` value that is not valid JSON fails validation (`objectVariantSchema` in `variants/schemas/variant.schema.ts`).
- For a `boolean` flag, an empty list is seeded with `true` and `false`. The list offers no add or delete button, and the value is locked. The names and descriptions stay editable.
- Other types add a variant with an empty name and a default value (`''`, `0` or `{}`). Deleting one asks for confirmation.
- A variant form validates on blur with the schema of the flag type (`getVariantSchemaByType`). The item header previews the edit as it is typed and shows "Invalid" when the form is invalid. A duplicate name shows a warning under the list title, and the form does not block on it. The form-level schema requires at least one variant, each with a name and a non-empty value.
- `mapToFormVariants` and `mapToApiVariants` convert between the API and the form shape.

## Targeting

`targeting/` edits the targeting rules of a flag. The API tries the rules in list order and serves the outcome of the first that matches. When none matches, the default strategy applies.

- `TargetingList` is a controlled component like `VariantList`: `targetings`, `variants` and `onChange`, plus optional `disabled` and `disableCelValidation`. Adding a rule is disabled while the flag has no variant, and a message replaces the empty state.
- A rule is a `Targeting`, one of three generated types told apart by `type`. All three have a `name` and a CEL `rule`.
  - `basic` adds a `variant`.
  - `rollout_date` adds a `start` and an `end`, each with a `date`, a `percentage` and a `variant`.
  - `rollout_percentage` adds a `distribution` of percentages per variant.
- The list shows each rule with its position. A user reorders rules by dragging a card (`@dnd-kit`, activation after 8 px), with the keyboard (dnd-kit's `KeyboardSensor`) or with the arrow buttons, and edits or deletes one from its card. A percentage rollout rule also shows its distribution as a stacked bar (`DistributionBar`). Deleting asks for confirmation.
- `TargetingFormDialog` creates or edits a rule. Only the create mode offers the type select. Save stays disabled while the form is invalid, unchanged, submitting or waiting for the lint. Clicking outside does not close the dialog.
- Each type has its own form schema in `targeting/schemas/targeting.schema.ts`, built on the generated `zBasicTargeting`: a name and a rule are required, and so are the variant of a `basic` rule and the dates, percentages (0 to 100) and variants of a `rollout_date` rule. A `rollout_percentage` distribution must total 100 (`validateDistribution`).
- **The rule field.** `CelField` shows the rule as a coloured, read-only preview. A click opens the CEL editor dialog, which edits a draft and commits it on Apply. The editor is the [`cel-editor` functional](../../functionals/cel-editor/README.md).
- **What the editor knows comes from the server.**
  - `useTargetingEditorSupport` fetches the names a rule may read (`targetingContextQueryOptions`, kept for five minutes). When the request fails, for instance without the scope, the editor gets no schema and still completes CEL's own vocabulary.
  - The schema also carries the values a string fact is compared with (`knownValues`): the organization's plans for `__kaiten.license.familySlug`, its license versions, archived ones included, for `__kaiten.license.slug`, its deployment zones for `__kaiten.deploymentZone.slug`, and the fixed sets of `__kaiten.license.type` and `__kaiten.instance.status`, with suggestions for `lifecycleStage` and the zone `type`. After `==`, `!=` or inside `in [...]` the editor offers them, each with its name, and inserts the literal; hovering a known literal says what it is. The rule stays plain CEL: `__kaiten.license.familySlug == 'bronze'`.
  - The lint refuses a comparison of those five facts with a literal that is not one of their values, such as `familySlug == 'bronzee'`, and underlines the literal. It checks `==`, `!=` and `in` against string literals only, and skips a fact whose list could not be read.
  - `TargetingBaseFields` wires the lint as an async field validator, debounced by 400 ms, on change and on submit, so the verdict that draws the editor's markers is the one that disables Save.
  - A lint that cannot be reached does not block a save. The feature has no CEL validator of its own; the editor also runs a local syntax check, which its README describes.
  - The issues are shown in English, as the server words them.
- **Test.** The editor toolbar has a Test button, disabled while the rule is empty. It opens `CelTestDialog`, which runs the draft rule through `POST /feature-flags/targeting/test` for an optional instance, a targeting key and a JSON context. It reports whether the rule matched, was invalid or failed to evaluate, and shows the facts the server computed. When the request itself fails, it shows the API's message in an alert and no outcome.

## Rollout

`rollout/` holds the two controls that edit a rollout, used by the default strategy and by the targeting forms.

- `logic/flag-serving.ts` of `@/domains/flag-signals` reads strategies without evaluating CEL or reading the clock. It normalizes only positive weights in variant-name order, marks a weightless rule skipped, and keeps rule order before the default. Dated bounds themselves are running: before the start everyone gets the start variant, after the end everyone gets the end variant regardless of its configured percentage. Between them the end share is interpolated and clamped. Equal variants merge. The same arithmetic reads defaults. Each function takes an explicit `Date`; components capture one instant per mount and accept `now` for deterministic rendering.
- `RolloutPercentageConfig` edits a distribution of percentages per variant. With two variants, one slider moves both shares. With three or more, each variant has a slider and the shares are rescaled to whole percentages that total 100. Adding a variant splits the total evenly and gives the remainder to the new one. Removing one rescales the others in proportion. A button resets to an even split. The total is shown in the error colour when it is not 100. The arithmetic is in `rollout/logic/rollout-percentage-config-helpers.ts`.
- `RolloutDateConfig` edits a start and an end, each with a date, a percentage and a variant. The percentage sliders keep the start at or below the end: raising the start above the end pulls the end up, and lowering the end below the start pulls the start down. The caller renders the variant selects (`renderSelectField`, required) and, optionally, the date pickers (`renderDatePicker`). The targeting form supplies TanStack Form fields for both.
- The targeting form refuses a distribution that does not total 100. The default-strategy form does not check the sum, and the Overview tab styles the total as an error when it is not 100.

## Tests

Run from `app/`.

- **Unit** (`pnpm run test`):
  - `components/__tests__/feature-flag-card.test.tsx`: the confirmation before switching a flag.
  - `components/__tests__/feature-flag-list.test.tsx`, `flag-card-details.test.tsx`: optional readings, attention order, counts and keyboard disclosure.
  - `hooks/use-flag-evaluations.test.tsx`: optional summary states. The signals, the rank and the serving arithmetic are tested with their domain.
  - `components/__tests__/feature-flag-detail-page-content.test.tsx`: the layout of the evaluation table for large payloads.
  - `components/__tests__/feature-flag-form.test.tsx`: the stepper in create mode, Next disabled until the step is valid, the configure tabs (no Basic Information), the blockers tooltip.
  - `components/__tests__/feature-flag-feature-card.test.tsx`: the Feature a flag serves, the sentence of a flag that serves none, the read of a session that may not list Features, a failed read and its Retry. `feature-flag-feature-card.link.test.tsx`: what the card offers by the scopes, the role in each of its values and saved in place, the unlink and its refusals. `link-to-feature-dialog.test.tsx`: what the dialog offers, what it sends, its refusals and its states. `routes/feature-flags/-tests/link-feature-route.test.tsx`: how the route of the dialog is left.
  - `components/__tests__/feature-flag-overview.inline-edit.test.tsx`: the Overview tab's editors: a name saved on top of the flag as the API holds it, an empty name refused, a flag deleted meanwhile, a beta stage set as a metadata key, the slug and type read only.
  - `hooks/use-save-feature-flag-fields.test.tsx`: one field on top of the flag as the API holds it, a metadata key set or removed alone, nothing written for a flag deleted meanwhile. `hooks/use-feature-flag-writes.test.tsx`: the switch of a card.
  - `hooks/use-feature-flag-form.test.tsx`: create and update submissions, cancel, the type change dialog.
  - `schemas/__tests__/feature-flag.schema.test.ts`, `variants/schemas/__tests__/variant.schema.test.ts`: the form and variant schemas.
  - `rollout/__tests__/`: `RolloutDateConfig` and `RolloutPercentageConfig` through their sliders and buttons, and the arithmetic on distributions (`rollout-percentage-config-helpers.test.ts`: every result adds up to 100, with no `NaN`).
  - `targeting/` has no unit test.
- **Stories** (`pnpm run storybook`; `pnpm run test:stories` runs them as tests):
  - `components/feature-flag-form/stories/feature-flag-form.stories.tsx`
  - `components/feature-flag-detail/stories/feature-flag-beta-card.stories.tsx`, `feature-flag-feature-card.stories.tsx`
  - `components/stories/feature-flag-stats-cards.stories.tsx`
  - `variants/components/stories/variant-list.stories.tsx`
  - `targeting/components/stories/targeting-list.stories.tsx`
  - `targeting/components/stories/targeting-form-dialog.stories.tsx`
  - `rollout/stories/rollout-percentage-config.stories.tsx`
- **E2E** (`pnpm run test:e2e:app`), in `app/e2e/app/feature-flags/`:
  - `feature-flags.attention.spec.ts`: attention order, count filtering, periods and retention, summary refusal, billing off, keyboard disclosure and switch confirmation.
  - `feature-flags.read.spec.ts`: list, filter, detail tabs. `feature-flags.read.number.spec.ts` and `feature-flags.read.object.spec.ts` read a `number` flag and an `object` flag (the second also evaluates it).
  - `feature-flags.create.spec.ts`: creating a flag.
  - `feature-flags.update.spec.ts`: a rename and a description edited in place, then a new targeting rule in configure mode.
  - `feature-flags.toggle.spec.ts`: the switch of a card.
  - `feature-flags.evaluation.spec.ts`: Try it and the recorded sample.
  - `feature-flags.errors.spec.ts`: a server error on creation.
  - The card of the Feature a flag serves and the link managed from it, and the cards of the flags on the page of a Feature, are read in `app/e2e/app/feature-catalog/` (`features.links-flag-page.spec.ts`, `features.links-flag-page.layout.spec.ts`, `features.links-flag-page.dialog-leaving.spec.ts` and the specs of the links), where the models of the Features and of the flags are served together.
  - The drivers are `app/e2e/app/_support/drivers/feature-flag-*.driver.ts` and `feature-flags-list.driver.ts`. The accessibility and mobile specs also open the list.

## Public API

`app/src/features/feature-flags/index.ts` exports the components and the query helpers that routes use:

- Search: `SIGNAL_FILTERS`, `SignalFilter` for the route's validated signal search.
- Components: `FeatureFlagsPageContent`, `FeatureFlagForm`, `FeatureFlagConfigurePage`, `FeatureFlagDetailPageContent`, `FeatureFlagDetailOverviewTab`, `FeatureFlagDetailVariantsTab`, `FeatureFlagDetailTargetingTab`, `FeatureFlagDetailEvaluationTab`, `LinkToFeatureDialog`, `FeatureFlagList` and `FeatureFlagStatsCards`.
- Queries: `featureFlagsQueryOptions`, `featureFlagQueryOptions`, `mergeFeatureFlagIntoCache` and `revalidateFeatureFlagsListQuery`.

Only routes import the barrel, as the feature root is reserved to them. The routes of this feature import it as follows:

```tsx
// app/src/routes/feature-flags/new/index.tsx
import { createFileRoute } from '@tanstack/react-router';
import { FeatureFlagForm } from '@/features/feature-flags';

export const Route = createFileRoute('/feature-flags/new/')({
  component: RouteComponent,
});

function RouteComponent() {
  return <FeatureFlagForm />;
}
```

The route files import:

- `index.tsx`: `FeatureFlagsPageContent` and `featureFlagsQueryOptions`.
- `new/index.tsx`: `FeatureFlagForm`.
- `$featureFlagSlug/route.tsx`: `FeatureFlagConfigurePage`, `FeatureFlagDetailPageContent` and `featureFlagQueryOptions`.
- `$featureFlagSlug/variants.tsx`, `targeting.tsx`, `evaluation.tsx` and `index.tsx`: the tab component of the same name.

No route imports `FeatureFlagList`, `FeatureFlagStatsCards`, `mergeFeatureFlagIntoCache` or `revalidateFeatureFlagsListQuery` today.

`variants/`, `targeting/` and `rollout/` each have an `index.ts`, and `app/scripts/architecture-rules.ts` keeps them private to this feature: nothing outside `features/feature-flags` may import them. Inside the feature, imports are relative. See [Import rules](../../../docs/AI_CONTEXT.md#import-rules).

- `variants/index.ts`: `VariantList`, `variantFormSchema`, `mapToFormVariants`, `mapToApiVariants` and the types `Variant`, `VariantFormValues`, `VariantFormState` and `VariantListProps`.
- `targeting/index.ts`: `TargetingList`, `TargetingFormDialog`, the guards `isBasicTargeting`, `isRolloutDateTargeting` and `isRolloutPercentageTargeting`, and the types `Targeting`, `TargetingListProps`, `TargetingFormDialogProps`, `TargetingFormValues` and one form values type per rule type.
- `rollout/index.ts`: `RolloutDateConfig`, `RolloutPercentageConfig` and their prop types.
