# Feature catalog

What the pages of a Feature share: the stage a Feature is at, the period its target
aims at, and how both read in the console. The domain owns no page, no route, no query
and no form: the list, the page of a Feature, its timeline and its dialogs are in
[`features/feature-catalog`](../../features/feature-catalog/README.md).

The vocabulary is a domain, not a part of the feature, so that a feature that has to show
a Feature, and so cannot import `features/feature-catalog` (see
[Import rules](../../../docs/AI_CONTEXT.md#import-rules)), finds its stage, its period and
their words in the layer every feature may import, written once instead of extracted from
the first screen and reworked by each one that follows. Part of what `index.ts` exports
has no caller outside `features/feature-catalog`: it is the vocabulary a screen that shows a
Feature is built against.

The only feature that consumes it is `features/feature-catalog`: the list, the page of a
Feature and its dialogs. No page of a feature flag, an entitlement, a Release or an Instance
shows a Feature.

## What it holds

- **The stage**: the `FeatureStage` type, the six stages in lifecycle order, their rank,
  the key of the name of each, and their look: `FeatureStageBadge` and `FeatureStageMark`.
- **The period of a target**: reading `2027`, `2027-H1`, `2027-Q1` and `2027-03`, spelling
  them back, their first and last instants, how two of them compare, and how one reads in
  the language of the console.
- **What a target looks like**: `FeatureTargetLabel`, the stage aimed at and the period.

The icon of the entity is not here: it is `dataModelIcons.feature` in
`@/lib/data-model-icons`, as for every entity.

## What it must never hold

- A query, a mutation, a schema or a form of a Feature, a page, a route or the timeline:
  they belong to `features/feature-catalog`.
- A reading of a target against today's date, "late", "reached" or "passed". A target is
  what was set, and `FeatureTargetLabel` draws it as it is.
- A stage the API did not send. The contract types `Feature.stage` optional and always
  sends it; `FeatureStageBadge` draws nothing for `undefined` and never invents PLANNED. A
  stage that is none of the six, which a later API could send, is a neutral badge with the
  API's word, so that it does not fail the page; `FeatureStageMark` and the tables keyed by
  stage take the six only.
- Anything that knows a flag, an entitlement, a Release or an Instance. How a Feature is
  linked to them is for the feature that shows the link.

## Structure

```txt
app/src/domains/feature-catalog/
├── components/   # FeatureStageBadge, FeatureStageMark, FeatureTargetLabel, and the look of each
│                 # stage (feature-stage-looks.ts); stories/ shows them in both themes
├── hooks/        # useFeaturePeriodFormatter
├── logic/        # feature-stage.ts (the stages, their rank, the keys of their names),
│                 # feature-period.ts (reading, spelling, dates, order of a period),
│                 # feature-period-format.ts (how a period reads in a language)
├── __tests__/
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

## Tests

`__tests__/` holds the unit tests of the stages (their order, the contract's enum, the name
of each in both languages), of the periods (every shape read and spelled back, what is
refused, the dates of each unit including December and the fourth quarter, the order of
periods whose ends meet, the agreement with the contract's pattern), of how a period reads
in English and in French (and in a time zone west of Greenwich), and of the three
components and the hook. `components/stories/feature-stage-badge.stories.tsx` and
`feature-target-label.stories.tsx` show the six stages, the marks, the badge on each surface,
the four period shapes, a Feature with no target and the longest stage with the longest
month. They run as tests with a blocking accessibility check, in the dark theme of the
storybook; `StagesLight`, `OnEverySurfaceLight` and `EveryStageAimedAtLight` run the stages,
the surfaces and the targets in the light theme too.

## Public API

`index.ts` exports the three components, `useFeaturePeriodFormatter`, and the logic and the
types above. Features and routes import it as `@/domains/feature-catalog`. The domain imports
the generated types of `@/api-client`, `@/lib/app-locale` for the language, and no feature.
