# Feature catalog

A Feature is something the product promises, ships and retires: a name and a slug, a stage it is at, an optional target (the stage it aims at next and the period it aims at it for), tags, and a history that records every change of stage and of target. This feature is the catalogue of them in the Catalog section of the console: a list that searches, filters and sorts every Feature of the organization, and the page of one Feature with its details, its lifecycle and its timeline.

What every screen shares about a Feature, the stage and its look, the period of a target and how it reads in a language, is the domain [`feature-catalog`](../../domains/feature-catalog/README.md), written ahead of the features that will show a Feature on their own pages. This feature holds the pages, their data and the timeline.

## Routes

| URL                              | Route file                                               | What it renders                                                                                                                                                                 |
| -------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/catalog/features`              | `app/src/routes/catalog/features/index.tsx`              | `FeaturesPageContent`: the list. Its loader reads every Feature.                                                                                                                |
| `/catalog/features/$featureSlug` | `app/src/routes/catalog/features/$featureSlug/route.tsx` | `FeatureDetailPage` around an `<Outlet />`. `beforeLoad` reads the Feature and gives the breadcrumb its name, and starts the first page of the timeline without waiting for it. |

The Features are the third entry of the Catalog section of the side navigation (`catalogSubRoutes` in `app/src/routes/-components/side-nav/side-nav.constants.ts`), after the licenses and the entitlements, listed on every deployment: no gate on billing and none on a scope, as those two have none. `/catalog` opens on the licenses.

The routes carry no billing guard and no billing error component: the Features are not billing's. They keep the default error, not-found and pending components of the router. A session whose token holds no `read:features` is answered 403 by the API, and `RouteError` draws the restricted-access page with the API's own words; a slug that names no Feature is the not-found page, with the way back to the Features (`catalog/features` is a section of `app/src/lib/navigation/segment-labels.ts`).

`FeaturesPageContent` and `FeatureDetailPage` take `children`, drawn after the page, for a dialog a route opens over it.

## Structure

```txt
app/src/features/feature-catalog/
├── index.ts
├── queries/
│   └── feature-query-options.ts   # the list, one Feature, the history of one Feature
├── utils/
│   ├── feature-list.ts            # what the columns of stage and target sort by
│   ├── feature-filter-fields.ts   # the search, the stage and the tags as filter fields
│   └── feature-timeline-rows.ts   # an entry of the history to what a row of the timeline shows
└── components/
    ├── list/                      # the page of the list: toolbar, table, columns, empty states
    ├── detail/                    # the page of a Feature: header, details card, lifecycle card
    ├── timeline/                  # the timeline card, its list, one entry, a Release reference
    ├── shared/                    # the tag chips, the way an absent value is written
    ├── stories/                   # Features/FeatureCatalog/List and Features/FeatureCatalog/Page
    └── __tests__/
```

Paths elsewhere in this page start at the repository root. The pieces come from outside: `Page`, `DetailCard`, `DetailEntityLayout`, `FilterTableLayout` and `DataTable` from `@/functionals/*`; the stage badge, the target label, the order of periods and the name of a period from the domain `@/domains/feature-catalog`; `PagedListSkeleton`, `ListEmptyState` and `TableEmptyMessage`, the neutral pieces of a feed and of an empty list that the billing domain keeps for every feature that has one (its problem components are worded for billing, so the timeline draws its refusals with its own, `components/timeline/timeline-problems.tsx`); the dates and the name of an author from `@/lib/detail`.

## Data

| What         | Operation                                                                  | Where                                                                                                                                            |
| ------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| The Features | `listFeatures`, every page                                                 | `featuresQueryOptions`, from `allFeaturesOptions()` in `app/src/lib/api/all-pages-query-options.ts`, under the generated key                     |
| One Feature  | `getFeature`                                                               | `featureQueryOptions(slug)`                                                                                                                      |
| Its history  | `listFeatureHistory`, a page of `FEATURE_HISTORY_PAGE_SIZE` (50) at a time | `featureHistoryQueryOptions(slug)`: an infinite query on the generated infinite key, with the cursor of the last page as the next page parameter |

- **The list is read whole.** The console walks the cursor of the API to its end, 200 rows at a request, then searches, filters, sorts and pages the rows itself, as it does for every list of the catalogue. The `stage` and `tag` parameters of the API are not used. The key is the generated key of the first page, so that the invalidation of the list reaches it.
- **The history is a feed.** An infinite query under the generated infinite key, with its own `queryFn`: the generated infinite options type the function as possibly `skipToken`, and leave the paging to the caller. The first page asks for no cursor, each next one for the cursor the last page gave while it says there is more. The query is not retried and not asked again on mount: a refusal of the first page is the answer the timeline shows.
- **The route warms what the screen cannot do without.** `ensureQueryData` for the list, in its loader, and for the Feature, in `beforeLoad`, so that a refusal or a missing slug is the error of the route. The first page of the history is started in `beforeLoad` too, with `prefetchInfiniteQuery` and without waiting for it, so that a slow history never delays the page: the card of the timeline reads its own feed, draws its skeleton while the page is on the way and its own refusal.
- **Invalidation of a later write reaches all three** by the generated keys: `listFeaturesQueryKey()`, `getFeatureQueryKey({ path })` and `listFeatureHistoryQueryKey({ path })`, the last of which is a prefix of the infinite key.

## Behaviour

- **The list.** The name with its slug under it, the stage as a badge, the target (the stage it aims at and the period), the tags (the first two and a "+n" that names the rest in a tooltip and for a screen reader), since when the Feature is at its stage, and when it was created. Every column can be hidden but the name (`columnChooser="features"`); the chooser has no column hidden by default, so Created shows until a person hides it. Unsorted, the rows are in the API's order, newest created first.
- **Sorting.** The name from A. The stage along the lifecycle, Planned first (`sortDescFirst: false`), whatever the alphabet says. The target by where its period ends, then where it starts, the nearest first. A Feature with no target is last in either direction (`sortUndefined: 'last'`), and so is one the API sent without a stage. The dates start from the latest.
- **Search and filters.** The search matches the name and the slug, in part and in any case. The Filter menu has the stage, any of the stages picked, and the tags, among the tags the Features read carry, any of the tags picked: a Feature that carries one is enough. The advanced rules, offered in the same menu, add "contains all of" for the tags. With no tag on any Feature the tag filter is not offered. The filters live in the page, not in the address, and a refetch does not reset them.
- **Two empty states.** An organization with no Feature gets the empty state of the page, which says what a Feature is and shows no table. A search or a filter that hides every row gets "No feature matches" in the table, with a button that takes the filters off.
- **The page of a Feature** has no tabs. Its header holds the name, the stage badge and the description held to two lines (the whole of it is in the details). Under it, side by side from a wide window, the Details card (slug, description, tags, created and updated, as dates: a Feature has no author fields) and the Lifecycle card (the stage and "Since {date}", and the target as it was set). Then the timeline card. A value a Feature has not got is a dash, "No tags" or "No target", as the other detail cards write it.
- **A stage is told by its badge, never by its colour alone.** The stage is the domain's `FeatureStageBadge`, an icon and a word; a Feature the API sent without a stage draws none and invents none. A stage this build does not know is a neutral badge with the API's word. A target is the domain's `FeatureTargetLabel`, and reads as it was set: nothing says it is late or reached.
- **The timeline** is an ordered list, newest first, in the order the API gives, which is the order of recording: two entries may share an instant (a Feature created with a target has two), so nothing reads or sorts them by date. Each entry has a rail and a marker, its date and time, its sentence, who made it and the note it was given, quoted, with its line breaks. `toTimelineRow` (`utils/feature-timeline-rows.ts`) turns an entry into what a row shows, with no wording:
  - a change of stage that left no stage is the creation, "Created at stage" and its badge, and any other is "Moved from" one stage "to" another, each a badge; the marker is the fill of the stage reached;
  - "by {name}" is the name `getAuditDisplayName` gives the author, so that Kaiten itself reads "Kaiten (system)"; an author the API names by nothing but an id has no "by", since the name falls back to that id; a Release a stage came with is "with release {version}", a link to `/releases/$releaseSlug` while the Release exists and plain text once it was deleted (the entry keeps its slug and version, and the id is null);
  - a change of target is "Target set" (the target), "Target removed" ("was" the target) or a move, which always prints both targets: the same stage aimed at a later period is "Target postponed", in the warning tone, at an earlier one "Target brought forward", and periods are compared by where they end (`2027` and `2027-Q4` end together), so the same period or another stage is "Target changed";
  - any other kind, which the API lists and does not record yet (`FLAG_LINK`, `ENTITLEMENT_LINK`, `CARRIED`), a kind this build does not know, an entry without what its kind says it holds and a move to a stage this build does not know, is a neutral row with its date and its author and no sentence.
- **The states of the timeline** are the ones of a feed: rows to be while the first page is on the way, the refusal of the first page in the API's words with a Retry (none for a 403, which asking again does not change), an empty state, and the entries with "Load more" under them until the API says there is no more. A refusal of a next page shows under the entries read, which stay, and "Load more" stays to ask again. The button says no count: the API gives none.
- **The words** follow the console's texts for the Feature (the audit labels, the webhook group, the scope). In French a Feature is "une fonctionnalité" and its stage "une étape", both feminine ("Aucune fonctionnalité", "Créée à l’étape", "Passée de l’étape … à l’étape …"), and "release" stays a French word. In English the word is capitalised in a title, a header, a column and a button ("Features", "Stage") and lowercase inside a sentence ("No feature matches", "this feature"), as the console writes "feature flag". The texts are the keys `Pages.Features.*`, and the domain's `Features.FeatureCatalog.*`.
- **Dates** come from the API in UTC and are written in the zone and the language of the browser by `formatDate` and `formatDateTime` of `@/lib/detail`. A period is written by the domain, in the language of the console.
- **The page is a scrolled region a keyboard can reach.** The cards and the timeline scroll under the header in a region that takes the focus (`role="region"`, named by the Feature), for a Feature with no link or button in them has nothing else to focus.

## Tests

- Unit tests are in `utils/__tests__/` (the sort keys, the filter fields applied as the list applies them, in both modes of the tags, and `toTimelineRow` for every case) and `components/__tests__/` (the list page and the page of a Feature against mocked requests: rows, search, filters, sorts, both empty states, and the timeline's states, "Load more", a refusal of the next page, and the French reading). `app/src/lib/api/__tests__/all-pages-query-options.test.ts` covers `allFeaturesOptions`.
- Stories are `components/stories/feature-list.stories.tsx` (`Features/FeatureCatalog/List`) and `feature-page.stories.tsx` (`Features/FeatureCatalog/Page`): the list loaded, with a long name and many tags, sorted, empty and with no result; a Feature with a row of every kind, with nothing optional, with a long name, a history that pages, a failed first page, a failed next page, a first page on the way and an empty history. They run as tests with the blocking accessibility check, on the router fixture.
- End to end, `app/e2e/app/feature-catalog/`: `features.read.spec.ts` reads the list (the entry of the Catalog, the columns, the search, the filters, the sorts, the empty organization, 230 Features, the scope a session lacks) and the page of a Feature (its details and lifecycle, each case of the timeline of the default scenario, a history of 125 entries read to its end, a slug that names no Feature), `features.read-errors.spec.ts` the refusals of the reads, and `features.french.spec.ts` the French reading; `app/e2e/app/accessibility/accessibility.features.spec.ts` checks the list and the page in both themes and that a keyboard reaches the scrolled page. The model that answers as the API does, `FeatureCatalogAppModel`, its scenarios and its installer are described in `app/e2e/README.md`; `FeatureCatalogDriver` (`app/e2e/app/_support/drivers/feature-catalog.driver.ts`) is the page object. `app/e2e/bootstrap/dev-mock.spec.ts` visits the list and two Features of `pnpm run dev:mock`.

## Public API

`index.ts` exports `FeaturesPageContent`, `FeatureDetailPage`, and the query options `featuresQueryOptions`, `featureQueryOptions` and `featureHistoryQueryOptions`. The two routes above import them as `@/features/feature-catalog`. [Import rules](../../../docs/AI_CONTEXT.md#import-rules) say what a feature may import, and that no other feature imports this one: what the features that will show a Feature on their own pages need is in the domain.
