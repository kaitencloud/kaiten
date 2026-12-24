# Feature catalog

What the pages of a Feature share with the pages of a feature flag, of an entitlement and of a Release:
the stage a Feature is at, the period its target aims at, how both read in the console, the
read of the Features linked to a flag, to an entitlement or to a Release, and what a link is
made of: who may write one, its reads and its writes, what they refresh, the role of a flag's link and its
editor, what its dialogs have in common, the dialog that links a flag, an entitlement or a Release
to a Feature from its own page, and the reads and writes of the Releases named as carrying a
Feature. The domain owns no page and no route: the list, the page of a Feature,
its timeline, its cards of links and its dialogs are in
[`features/feature-catalog`](../../features/feature-catalog/README.md).

A link is one record seen from two pages, the Feature's and that of its object, a flag, an
entitlement or a Release: both manage the same links. The pages of those objects are in features of
their own, which cannot import `features/feature-catalog` (see
[Import rules](../../../docs/AI_CONTEXT.md#import-rules)), so the vocabulary of a Feature and
what a link is made of are here, in the layer every feature may import, written once instead
of extracted from the first screen and reworked by each one that follows.

`features/feature-catalog` uses the vocabulary, and writes the links from the page of a
Feature. `features/feature-flags` links, gives a role to and unlinks the Feature of a flag from
the flag's page, and `features/entitlements` and `features/releases` link and unlink the Features of
an entitlement and of a Release from their pages. No page of an Instance shows a Feature. Part of
what `index.ts` exports has no caller outside `features/feature-catalog`: it is what a screen that
shows a Feature or one of its links is built against.

## What it holds

- **The stage**: the `FeatureStage` type, the six stages in lifecycle order, their rank,
  the key of the name of each, and their look: `FeatureStageBadge` and `FeatureStageMark`.
- **The period of a target**: reading `2027`, `2027-H1`, `2027-Q1` and `2027-03`, spelling
  them back, their first and last instants, how two of them compare, and how one reads in
  the language of the console.
- **What a target looks like**: `FeatureTargetLabel`, the stage aimed at and the period.
- **The Features linked to an object**: `featuresLinkedToFlagQueryOptions(flagSlug)`,
  `featuresLinkedToEntitlementQueryOptions(entitlementSlug)` and
  `featuresLinkedToReleaseQueryOptions(releaseSlug)`, the list of Features narrowed
  by the slug of a flag, of an entitlement or of a Release, read whole as the console reads its
  lists. A flag serves one Feature at a time, so its read holds one at most; an entitlement may
  have any number, and so may a Release, whose read holds those it is named as carrying by an
  entry that has not ended. Each is a key of the list of Features with the filter in it, so the
  invalidation of the lists of Features, and of the lists narrowed by that slug, reaches it.
  It needs `read:features`, which the screen that reads it checks.
- **What draws them**: `useLinkedFeatures(filter)` reads them for the page of a flag, of an
  entitlement or of a Release, only for a session whose token holds the scope of listing
  Features, and is never retried; it answers `needsScope`, `loading`, `failed` or `ready`. `LinkedFeatures`
  draws that read: a skeleton, one sentence for a session that may not list Features, the
  problem with a way to ask again, the sentence of the page when there is none, and the list,
  each Feature by its name as a link to its page, with the badge of its stage under it. Given a
  `previewSize` it folds the rest behind "Show n more", which hands the focus to the first
  Feature it adds. It writes nothing itself: a screen that manages the links hands on the
  `action` drawn on the line of each name, and as `children` what a row says of the link beside
  the stage. `ReadProblem` and `ReadProblemAlert` say a refusal of
  a read in the API's words. The cards of the Feature's own links use `ReadProblemAlert` and
  draw their Retry themselves, to keep it while the read is out; `isRefusedRead` tells them,
  as it tells `ReadProblem`, that a session refused (403) is offered none.
- **The link of a Feature to one flag**: `useFlagLinkOfFeature(featureSlug, flag)`, for the
  page of the flag. The role of a link is not on the Feature, so it is read from the links of
  the Feature, under the key the page of the Feature reads them by, and matched by the flag's
  id.
- **The dialog that links from the page of an object**: `LinkToFeatureFormDialog`, which the
  pages of a flag, of an entitlement and of a Release open by a route of their own. It takes the object
  (`target`, the slug of a flag, of an entitlement or of a Release), the request (`link`) and
  the words of the screen (`texts`); a role is asked for when the words say what it is for. Behind it,
  `useFeaturesToLink`, every Feature that is not archived, read under the key of the list of
  Features, and `featureChoiceLabelOf`, what the picker shows of each: its name and its stage,
  with its slug when another has the same name.
- **The order of what a picker that links offers**: `choicesByName(choices, locale)`, by name in
  the language of the console, then by slug. The three pickers use it: flags, entitlements and
  Features.
- **What a deletion refreshes**: `invalidateFeaturesOfDeletedObject(queryClient, { flag } |
  { entitlement } | { release })`, called by the delete of an entitlement and by that of a
  Release (no screen deletes a flag yet; the one that does calls it with `{ flag }`). The links of
  the object end with it
  and each Feature that held one gets an entry in its history, so the links and the history
  of every Feature read are marked stale and the lists narrowed by the object are read again.
- **Who may write**: `useFeatureWriteAccess()`, the gate of every control that leads to a
  write of a Feature, its links included. `useLinkDialogAccess(readScopes)` is that gate and
  the right to read what a dialog's picker offers.
- **The links of a Feature**: `featureLinkedFlagsQueryOptions(slug, includeEnded)` and
  `featureLinkedEntitlementsQueryOptions(slug, includeEnded)`, arrays the API does not page,
  and the writes, `useLinkFeatureFlag`, `useUnlinkFeatureFlag`, `useLinkFeatureEntitlement`
  and `useUnlinkFeatureEntitlement`.
- **The Releases named as carrying a Feature**: `featureLinkedReleasesQueryOptions(slug,
  includeEnded)`, an array the API does not page, and the writes, `useLinkFeatureRelease` and
  `useUnlinkFeatureRelease`.
- **What a write refreshes**: `invalidateFeatureLists`, `invalidateFeatureQueries` and
  `invalidateFeatureHistory`, which the writes of a Feature in `features/feature-catalog` use
  too, and, for a link, `invalidateFlagLink`, `invalidateEntitlementLink` and
  `invalidateReleaseLink`, which the writes above call.
- **The words of a refusal of a link**: `useLinkRefusalSentence` gives the console's sentence
  for one, already translated, and `refusalSaying` puts it on the problem for what shows its
  `detail`. `FLAG_LINKED_ELSEWHERE` and `ENTITLEMENT_IS_COMBINED` are the two codes a dialog
  that picks a flag or an entitlement places on that field.
- **The role of a flag's link**: the roles, their words (`ROLE_LABEL_KEYS`), the body that
  writes one (`roleBodyOf`), `FlagRoleText`, and `FeatureFlagRoleField`, the role edited where
  it is shown.
- **What the dialogs of a link share**: `UnlinkLinkDialog`, the confirmation that ends one,
  and `UnlinkLinkButton`, the action that asks for it; for a dialog that links,
  `useHeldLinkDialog` with `pickerOf` (nothing closes it while its request is out, and it opens
  on its picker), `useLatePickerFocus` (the picker of a form drawn after the dialog opened),
  `LinkDialogHeader`, `LinkDialogLoading`, `LinkDialogProblem` and `LinkDialogNotice` (its header,
  and what stands in the place of its form), and `isOutdatedLinkRefusal`, a refusal about a choice
  changed since it was sent.
- **Names told apart**: `featureNameAmong(listed)`, the name of a Feature, with its slug when
  another of those listed has the same name, for a screen that acts on one of them.
- **A value a Feature has not got**: `EMPTY_VALUE` and `EMPTY_VALUE_CLASS_NAME`, the dash of
  the screens of a Feature.

The icon of the entity is not here: it is `dataModelIcons.feature` in
`@/lib/data-model-icons`, as for every entity.

## What it must never hold

- A page, a route, the timeline, or a card of the page of a Feature: they belong to
  `features/feature-catalog`, and so do the creation, the edit, the change of stage and the
  delete of a Feature with their schemas and forms, the reads of the Feature itself and of its
  history, the dialogs that link from the page of a Feature with their forms, and where each
  shows a refusal. The words of the dialog that links from the page of a flag, of an
  entitlement or of a Release, and the request it sends, belong to the feature of that page.
- A reading of a target against today's date, "late", "reached" or "passed". A target is
  what was set, and `FeatureTargetLabel` draws it as it is.
- A stage the API did not send. The contract types `Feature.stage` optional and always
  sends it; `FeatureStageBadge` draws nothing for `undefined` and never invents PLANNED. A
  stage that is none of the six, which a later API could send, is a neutral badge with the
  API's word, so that it does not fail the page; `FeatureStageMark` and the tables keyed by
  stage take the six only.
- Anything that knows an Instance. Of a flag, of an entitlement and of a Release it knows their
  slugs and what a link says of them (a Release's version with it); what a flag, an entitlement
  or a Release is (its type, its beta stage, its components, where it is deployed, which of them
  can be linked) is for the screen that draws it.

## Structure

```txt
app/src/domains/feature-catalog/
├── components/   # FeatureStageBadge, FeatureStageMark, FeatureTargetLabel, and the look of each
│                 # stage (feature-stage-looks.ts); LinkedFeatures and ReadProblem; the role of
│                 # a link (feature-flag-role-field.tsx); unlink-link-dialog.tsx,
│                 # unlink-link-button.tsx, link-dialog.ts and link-dialog-states.tsx; the
│                 # dialog that links from the page of an object (link-to-feature-*.tsx);
│                 # empty-value.ts; stories/ shows the badge and the label in both themes
├── hooks/        # useFeaturePeriodFormatter, useLinkedFeatures, useFlagLinkOfFeature,
│                 # useFeaturesToLink, useFeatureWriteAccess, useLinkDialogAccess,
│                 # the writes of a link and of a Release's entry (use-feature-links.ts),
│                 # useSetFlagLinkRole,
│                 # useLinkToFeatureForm
├── queries/      # the Features linked to a flag, and to an entitlement; the links of a Feature,
│                 # the Releases named for it included, and the Features of a Release; what a
│                 # write to a link, a write to a Feature and the deletion of a flag, an
│                 # entitlement or a Release refresh
├── logic/        # feature-stage.ts (the stages, their rank, the keys of their names),
│                 # feature-period.ts (reading, spelling, dates, order of a period),
│                 # feature-period-format.ts (how a period reads in a language),
│                 # choices-by-name.ts, feature-choice.ts, flag-link-role.ts,
│                 # feature-link-refusals.ts, outdated-link-refusal.ts, linked-object.ts,
│                 # link-to-feature.schema.ts and its form options
├── __tests__/    # and one beside hooks/ and queries/
├── index.ts
└── README.md
```

## Behaviour

- **A stage is one of six, in lifecycle order.** PLANNED, ALPHA, BETA, GA, DEPRECATED,
  ARCHIVED. `FeatureStage` is the generated stage once it is known to be there
  (`NonNullable<Feature['stage']>`). Every table keyed by stage is a
  `Record<FeatureStage, ...>`, so a stage the contract gains fails the type check, and a
  test compares `FEATURE_STAGES` with the contract's enum. The keys of the names are written
  out in full, for no check reads a key built from a value at run time.
  `featureStageRank` is what a column of stages sorts by: the lifecycle, not the alphabet.
  In French the names agree with "une fonctionnalité" (Planifiée, Alpha, Bêta, Disponible,
  Dépréciée, Archivée), and a stage is "une étape".
- **A stage is told by its icon and its word, never by its colour alone.** The badge is the
  app's `Badge`, a `div`, so a sentence that holds one is not a `p`. Each stage has a tinted
  fill and a text drawn from the tokens of the theme, and `data-stage` carries the stage for
  a test. The text keeps above 4.5:1 on the page, a card and a muted row, in both themes
  (the stories check each surface, in the dark theme and in the light one). ARCHIVED has the
  lightest tint, because its muted text falls under 4.5:1 on a muted row in the dark theme
  with a stronger one. `FeatureStageMark` is the solid fill of the same stage as a dot, for
  a list of choices and a timeline: it is decoration, hidden from assistive technology, and
  sits beside the name or a sentence that says the stage. A mark is `data-stage-mark`, so
  that a test counts badges and marks apart.
- **A period has four spellings and one spelling each.** A year (`2027`), a half
  (`2027-H1`), a quarter (`2027-Q1`) and a month (`2027-03`), never a day.
  `parseFeaturePeriod` reads what the pattern of the contract reads, nothing else (a test
  compares the two), and answers `null` for the rest. `buildFeaturePeriod` is its reverse:
  a year of four digits, a month of two, and a `RangeError` for parts no spelling stands
  for (a fifth quarter), so that a wrong value never reaches the API as a good one.
- **A period has its dates in UTC, the end exclusive.** `featurePeriodStart` and
  `featurePeriodEnd` give midnight UTC; the end of the last period of a year is the first
  instant of the next, and a year under 100 stays that year.
- **Two periods compare by end, then by start.** `compareFeaturePeriods` takes two
  spellings and puts `2027-Q3` before `2027`, and `2027` before `2027-Q4`, which ends with
  it and starts later. It answers `null` when either is not a period, so the caller says
  where such a value sorts: a column of targets puts a Feature with none last.
- **A period reads in the language of the console.** `formatFeaturePeriod(value, t, locale?)`
  writes `2027`, `H1 2027` or `S1 2027`, `Q1 2027` or `T1 2027`, and `March 2027` or
  `mars 2027`. The month comes from `Intl` in UTC, so it is the month the period starts in
  for a reader west of Greenwich too. A year below 1000 keeps its four digits (`March 0027`), which `Intl` alone
  would write as a day. A value that is not a period is printed as it is, so
  that a spelling this build does not know still shows. `useFeaturePeriodFormatter` is the
  same function bound to the language of the console, for a component (`FeatureTargetLabel`
  takes it). `formatFeaturePeriodIndex` writes the part a year does
  not say (`T3`, `Mars`), and `FEATURE_PERIOD_UNITS`, `FEATURE_PERIOD_UNIT_LABEL_KEYS` and
  `featurePeriodIndexCount` give a form the units to choose from, their names and how many
  periods each has in a year.
- **A target is a stage and a period.** `FeatureTargetLabel` draws the badge of the stage
  aimed at, then the period, and carries them as `data-target-stage` and
  `data-target-period` for a test. A Feature with none says "No target" in muted text.
- **Who may write a Feature.** `useFeatureWriteAccess` answers `{ allowed, isPending }`:
  whether the token holds the scope of every operation that changes a Feature, read from
  `OPERATION_SCOPES` (the creation, the update, the delete, the change of stage, and the link
  and the unlink of a flag, of an entitlement and of a Release). It is false while the token is
  read and true for a token that says nothing of its scopes, which the API then judges with a 403 the
  screens show. A control that leads to a write is not drawn while it is pending or when it
  refuses. The gate is display only: the API checks the scope of every call.
- **A write to a link refreshes the links of its kind, the history and the Features of its
  object, and not the Feature.** A link changes nothing the Feature's own page shows, its
  `updatedAt` included, so `getFeature` is not read again; the timeline has a new entry; and
  the lists of Features narrowed by that flag, entitlement or Release (read by the page of that
  object) are read again whether or not one is on screen, through the key of the list with the
  filter in it. Naming a Release and withdrawing it are such writes. A refusal that says
  the screen is out of date (a Feature, a flag, an entitlement or a Release that is gone, a flag
  another Feature has, a pair that is not linked) refreshes the same, and a Feature that is gone
  has its own queries read again too (`logic/feature-link-refusals.ts`). A refusal because
  the Release is gone, of a link as of a withdrawal, also reads the organization's list of
  Releases again, which a link is chosen from, and the overview the list of releases is drawn
  from (`invalidateReleaseChoices`); the refusal is said without waiting for them. A refusal that is
  only about the request (a role, a combined entitlement, AI usage off) refreshes nothing. No
  hook toasts: the control that asked says what happened.
- **A refusal of a link is said in the console's words.** The API's sentences name the records by
  their slugs, in quotes and in English, so each code of the six writes to a flag, an
  entitlement or a Release has a sentence of the console (`logic/feature-link-refusals.ts`): a
  Feature, a flag, an entitlement or a Release that is gone, a pair that is not linked, a combined
  entitlement, a role the API does not take, and AI usage off, in the words the console has for it
  everywhere. A flag that another Feature serves names that
  Feature: the problem carries no name, so it is read after the refusal from the Features the flag
  serves (`featuresLinkedToFlagQueryOptions`), and the sentence names none when that read fails,
  as for a session that may not list Features, finds none, or does not answer in ten seconds, after
  which it is aborted: a dialog waits for it. A sentence is translated before it is shown, since a
  field and a toast take no values. Any other failure (a missing scope, a failure of the API) is
  shown as every error of the console is. On a screen that is not the Feature's page, where
  "this feature" would name nothing, the caller gives the Feature's name and the sentences that
  speak of the Feature name it: the codes of a flag, of an entitlement and of a Release have such a
  sentence. That the object itself is gone is said of "this" flag, entitlement or Release, the one
  the page is about.
- **The role of a link** is one of four, or none. A write restates the link, so a body with no
  role is how a link is left with none. `FeatureFlagRoleField` saves a pick at once, and reads
  as `FlagRoleText` for a session that may not write.
- **A link made from the page of an object.** The dialog reads the Features of the object and
  every Feature that is not archived, once it is open, so that its address opens too and the page
  asks for nothing more until then. A flag serves one Feature at a time: one that serves a Feature
  is told which, with nothing to send. An entitlement or a Release may have several: those it has
  are left out. What tells one kind of object from another is a switch on `linkedObjectOf`, so
  that none is taken for another.
  With no Feature to offer the dialog says why, under its title alone: the organization has none,
  every one is archived, or the object is linked to all the others. The Feature chosen keeps
  its name in the picker and in a refusal once the list no longer offers it. A form drawn after the
  dialog opened, a Retry included, gives its picker the focus.
- **A link is ended after a confirmation.** `UnlinkLinkDialog` takes the words of the screen
  and the request. Nothing closes it while the request is out, and the button pressed keeps the
  focus: a refusal is read in it, in the console's words, and it stays open, a Feature named in one
  word wrapping inside it. A refusal that comes after the page was left is said in a toast. Once the link is ended the focus goes to the control
  the screen names, since the one that asked is gone with what it was on.

## Tests

`__tests__/` holds the unit tests of the stages (their order, the contract's enum, the name
of each in both languages), of the periods (every shape read and spelled back, what is
refused, the dates of each unit including December and the fourth quarter, the order of
periods whose ends meet, the agreement with the contract's pattern), of how a period reads
in English and in French (and in a time zone west of Greenwich), of the three components of
the stage and the target and their hook, of `LinkedFeatures`
(`__tests__/linked-features.test.tsx`: each state of the read, what a session that may not
list Features is not asked for, the fold behind "Show n more" and the focus it hands on), of
the roles, of what each refusal of a link says has changed, of which object a filter of the
linked Features names and of what a picker shows of a Feature and in which order it lists its
choices. `queries/__tests__/` holds the
three reads of the linked Features (the filter each puts in the request and in its key, the
pages walked to the end, and the invalidation of the list of Features that reaches them), the
keys of the links of a Feature and what each write refreshes; `hooks/__tests__/` the gate, the
writes of a link and of a Release's entry against mocked requests, the sentence of each refusal
of a link in English and in French, with the read of the Feature that has a flag, the link of a Feature to
one flag, the Features a picker offers and the form of the dialog that links from the page of an
object. That dialog is read in `__tests__/link-to-feature-form-dialog.test.tsx` (what it offers
and sends, why there is nothing to send, a failed read, a session that may not link), its values
in `__tests__/link-to-feature-schema.test.ts`, and the confirmation while its request is out in
`__tests__/unlink-link-dialog.test.tsx`. The role editor, and the rest of the confirmation, are
read through the cards of the page of a Feature, of a flag, of an entitlement and of a Release, and
what the dialogs that link share also through those dialogs, in `features/feature-catalog`,
`features/feature-flags`, `features/entitlements` and `features/releases`. `components/stories/feature-stage-badge.stories.tsx` and
`feature-target-label.stories.tsx` show the six stages, the marks, the badge on each surface,
the four period shapes, a Feature with no target and the longest stage with the longest
month. They run as tests with a blocking accessibility check, in the dark theme of the
storybook; `StagesLight`, `OnEverySurfaceLight` and `EveryStageAimedAtLight` run the stages,
the surfaces and the targets in the light theme too.

## Public API

`index.ts` exports what is listed above: the components of a stage and of a target,
`LinkedFeatures`, `ReadProblem`, `ReadProblemAlert` and `isRefusedRead`, `FeatureFlagRoleField`,
`FlagRoleText`, `UnlinkLinkDialog`, `UnlinkLinkButton`, `useHeldLinkDialog`, `pickerOf` and
`useLatePickerFocus`, the header and the states of a link dialog, `LinkToFeatureFormDialog`,
`featureNameAmong`, `refusalSaying`, `isOutdatedLinkRefusal`,
the dash of an absent value, the hooks, the query options, the invalidations of a Feature's reads,
`invalidateReleaseChoices`, which the change of stage calls too,
and the logic and the types. `useSetFlagLinkRole`, `invalidateFlagLink` and
`invalidateEntitlementLink` stay inside the domain: the role field and the link hooks are their
only users, as the two hooks of a Release's entry are of `invalidateReleaseLink`. So do
`useFeaturesToLink`, `featureChoiceLabelOf` and the form of
`LinkToFeatureFormDialog`, which only that dialog uses. Features and routes
import it as `@/domains/feature-catalog`. The domain imports the generated types
and client of `@/api-client`; `@/lib/api` for the reads of whole lists and the scopes of the
operations; `@/lib/granted-scopes` for what a session may do; `@/lib/errors` for what a refusal
says; `@/lib/app-locale` for the language; `@/lib/utils`; `@/domains/billing` for `ProblemAlert` and
the code of a refusal, which are not about billing; `@/domains/release-management` for the key of the
releases' overview; generic components, hooks and `@/functionals/inline-edit`; and no feature.
