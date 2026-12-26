# Tables

The console shows lists of rows with `DataTable` from `@/functionals/table`, built on TanStack Table v9. This page shows how the pieces fit together on the screens that exist. The exports and props are documented in the [README of the functional](../../src/functionals/table/README.md), and the components are grouped by use in [table components](../05-components/table-components.md).

## Which composition for which screen

| Screen | Build it with | Example |
| --- | --- | --- |
| A list page: search, filters, a create button, a table | `FilterTableLayout` around a `DataTable` | `app/src/features/customers/components/customer-table.tsx` |
| A table inside a card of a detail page | `TableCard` with `TableCard.Table` | `app/src/features/feature-flags/components/feature-flag-detail/variants-tab.tsx` |
| Related items listed from a cell or a counter | `TableLinkedItemsDialog` | `app/src/features/customers/components/customer-instances-display.tsx` |
| A JSON value shown from a cell | `TableJsonDialog` | `app/src/features/feature-flags/components/feature-flag-table.tsx` |
| A feed the server pages: reports, events | `DataTable` with `pagination={false}` and a "Load more" button under it, with no count: the rows read so far are not the size of the feed | `app/src/features/instances/components/instance-detail/tabs/entitlements/usage-history/usage-history-reports.tsx` |

## A list page

A route loads the rows, a page component reads them and hands them to a table component of the feature. The route side is in [routes as assemblers](./routes-as-assemblers.md). The table component builds the columns, describes the filterable fields and renders the layout:

```tsx
// app/src/features/customers/components/customer-table.tsx (abridged)
const filterController = useFilterBuilder({
  data: customers,
  fields: filterFields,
  pinnedFilterIds: ['name'],
  debounceMs: 200,
  resetOnDataChange: true,
});

return (
  <FilterTableLayout controller={filterController}>
    <FilterTableLayout.Toolbar>
      <FilterTableLayout.ToolbarRow>
        <FilterTableLayout.Search filterId="name" />
        <FilterTableLayout.Actions>
          <GradientButton
            to="/customers/new"
            label={t('Pages.Customers.Mutation.titleNew')}
          />
        </FilterTableLayout.Actions>
      </FilterTableLayout.ToolbarRow>
      <FilterTableLayout.Filters />
    </FilterTableLayout.Toolbar>

    <FilterTableLayout.Content>
      <DataTable
        className="h-full"
        columns={columns}
        data={filterController.filteredData}
        getPath={getCustomerPath}
        bodyScrollable
      />
    </FilterTableLayout.Content>
  </FilterTableLayout>
);
```

- `useFilterBuilder` holds the filter state and returns `filteredData`. The field definitions (`FilterFieldDefinition`) and the toolbar are described in the [README of the `filters` functional](../../src/functionals/filters/README.md).
- `FilterTableLayout` takes the controller. `.Search` is the pinned search input for `filterId` plus the "Filter" button, `.Actions` holds the page actions on the right, `.Filters` shows the active filter chips, and `.Content` holds the table.
- `columnChooser="<table>"` on `FilterTableLayout` adds a "Columns" button beside "Filter", with which a person hides and shows columns of the table; the choice is kept in the browser (a TanStack DB collection), per organization and table, and a column can declare itself hidden by default (`meta.hiddenByDefault`). The instances, the deployment zones and the customers to watch have it, since one column per active metadata field pushes their last columns out of a narrow window, and so do the Features, whose six columns do the same without any metadata field. The name and the row actions cannot be hidden, and a hidden column keeps its filter. See the [README of the functional](../../src/functionals/table/README.md#choosing-the-columns).
- `bodyScrollable` with `className="h-full"` makes the body scroll under a sticky header and the table fill its parent. The page around it fixes its height: see [page scrolling](./page-scrolling.md).
- Filtering, sorting and paging run in the browser, on rows already loaded, so the whole list is loaded before it reaches the table. Two mechanisms do it, and both walk a cursor-paginated endpoint to its end with `fetchAllPages` (`app/src/lib/api/pagination.ts`). The REST lists, such as the entitlements, the invoices and the handoff queue, go through the helpers of `app/src/lib/api/all-pages-query-options.ts`. The customer, instance and release lists are GraphQL queries that call `fetchAllPages` themselves (`app/src/domains/customer-management/queries/use-customers-with-instances.ts`, `use-instances-with-relations.ts`, and `app/src/domains/release-management/queries/release-management-query-options.ts` for the releases).

Other list pages follow the same shape: `app/src/features/releases/components/release-overview/tables/release-table.tsx`, `app/src/features/entitlements/components/entitlement-table.tsx`, `app/src/features/instances/components/instance-table.tsx`, and the invoices of the organization (`app/src/features/billing/components/invoices/invoices-list.tsx`), whose URL holds the customer or the instance it is scoped to, which the API applies, and the view it is on. A scope like that is a chip beside the search (a `FilterChip` of `@/functionals/filters`, so that it reads like the chips of the filters), and what the API filters is never also filtered in the browser. The view is one of five status views, All, Overdue, Held, Handoff and Acknowledged, a row of `RouteTabs` above the toolbar told apart by the `?view=` of the URL, each with a count (`count` of the tab). The first three narrow the list of invoices in the browser. The last two show the handoff queue (`app/src/features/billing/components/handoff/handoff-list.tsx`), a list of its own with a search and filters of its own for each part. The queue is another operation, so its views do not wait for the invoices: those are only asked for, to count the tabs, and the tabs have no counts while they are pending or refused. Its row action is an icon button with a tooltip (`TableActionButton`), like the delete of the other lists. The `CustomerTable` story (`app/src/features/customers/components/stories/customer-table.stories.tsx`) renders one in Storybook.

## Views of one list, and tabs

A page that shows the same data in more than one way, a table or a list of cards, a list or a matrix, a table or a view that gathers the rows by customer, chooses the view with the `ViewSwitch` (`@/components/view-switch`): a pill of buttons with an icon and a word each, in the toolbar's actions, left of the primary button (`FilterTableLayout.Actions`). The view is the page's `?view=` search, the default one is left out of the address, and what only one view reads (a period, a level) travels in the search beside it and is dropped on the others. The title, the section tabs and the switch stay where they are when the view changes: the switch is in the same place of the toolbar in every view, and takes the focus back when a view draws it again.

The toolbar is the same in every view of a page: the same top edge, the same switch and primary button, and the same gap to what is under it. That gap is one value for every list page, 16 px, and belongs to `FilterTableLayout` (`.Content` and `.Controls` carry it, `stacked` carries it above the toolbar): a page does not override it, and a list that is not a table (the cards of the licenses and the add-ons, the audit trail's feed, the matrix) uses the same parts. A page whose filters are labelled fields inside a panel (the access users) keeps the rhythm of its panel.

The Webhooks Events page uses this pattern for Table and Matrix: `?view=matrix` compares events with webhooks from the same list read, and `?unheard=true` belongs only to that view. The matrix's row search is separate from the table's webhook search. Its read-only grid is `MatrixGrid` (`@/functionals/matrix-grid`), which pins the head and row headings and scrolls inside its own frame.

The sections of an area (Customers, Instances and Checkouts; the tabs of a detail page) are pages of their own and are chosen with tabs (`RouteTabs`, `Tabs`). The question to ask is whether the other choice shows the same rows (a view) or other things (a section).

## Columns

```tsx
// app/src/features/customers/components/customer-table.tsx (abridged)
import {
  type ColumnDef,
  createActionsColumn,
  DataTable,
  dataTableSortableHeader,
  FilterTableLayout,
} from '@/functionals/table';

const columns = useMemo<ColumnDef<Customer>[]>(
  () => [
    {
      accessorKey: 'name',
      header: dataTableSortableHeader(t('Pages.Customers.Table.Columns.name')),
    },
    {
      accessorKey: 'domain',
      enableSorting: false,
      header: t('Pages.Customers.Table.Columns.domain'),
      cell: ({ row }) =>
        row.original.domain ? (
          <span className="font-mono text-xs">{row.original.domain}</span>
        ) : (
          <span className="text-muted-foreground">-</span>
        ),
    },
    createActionsColumn<Customer>((customer) => (
      <CustomerTableActions customer={customer} />
    )),
  ],
  [t],
);
```

- **Types come from `@/functionals/table`.** TanStack Table v9 types take the table's feature set as their first parameter. The functional binds it (`dataTableFeatures`) and exports `ColumnDef<TData>`, `Row`, `Cell`, `Column` and `TableInstance` already bound, so a screen writes `ColumnDef<Customer>`. The library's own `ColumnDef<Customer>` from `@tanstack/react-table` does not type-check.
- **A sortable header is `dataTableSortableHeader(title)`.** It renders a button that toggles the sort and announces the state to screen readers. `enableSorting: false` turns the sort off for a column, as `createActionsColumn` does for its own.
- **`meta`** takes `headerClassName` and `cellClassName` (`DataTableColumnMeta`, in `app/src/functionals/table/logic/data-table-features.ts`) and `defaultSort: 'asc' | 'desc'`. The first column that sets `defaultSort` gives the table its initial sort, as the date column does in `app/src/features/webhooks/components/webhook-history/webhook-history-columns.tsx`. The `initialSorting` prop of `DataTable` overrides it.
- **Header texts are translation keys**, written in full and declared in both locales: see [i18n](../02-conventions/i18n.md). Wrap the column array in `useMemo` with `t` as a dependency, as the example does.

## Row actions

`createActionsColumn(render)` adds the right-aligned "Actions" column. Inside it, put `TableActions` and the shared buttons:

```tsx
// app/src/features/customers/components/customer-table-actions.tsx (abridged)
<TableActions>
  {customer.nbInstances > 0 ? (
    <TableForbiddenDeleteButton
      message={t('Pages.Customers.Table.warningDelete')}
    />
  ) : (
    <TableDeleteDialog name={customer.name} onConfirm={handleConfirm} />
  )}
</TableActions>
```

- **Never delete without a confirmation.** `TableDeleteDialog` wraps `DeleteConfirmationDialog` and calls `onConfirm` only once confirmed. `title`, `description`, `confirmDisabled` and `onOpenChange` are optional: `app/src/features/entitlements/components/entitlement-table-actions.tsx` passes `description`, `confirmDisabled` and `onOpenChange` to explain a delete that a license blocks.
- **A delete that is not allowed** shows `TableForbiddenDeleteButton` with the reason as its `message`. The reason is also the button's accessible name unless a `label` is given: a row that names the delete of its own record ("Delete Dark mode") gives one, so that a list of them is not a list of the same sentence, and the reason is then its accessible description.
- **Other icon buttons** use `TableActionButton`. Its `tooltip` is also its accessible label, unless it has an `aria-label` of its own, which the tooltip then describes.
- **The mutation lives in the actions component of the feature**, next to the table, never in a route. After a delete, refresh the list. Two helpers exist: `optimisticDeleteCallbacks` (`app/src/lib/optimistic-mutations.ts`, used by the entitlement actions) and `forgetDeletedCustomerQueries` (`app/src/domains/customer-management/queries/customer-query-invalidation.ts`, used by the customer actions, which also drops the deleted customer's detail query). See [query key invalidation](../02-conventions/query-key-invalidation.md).
- Do not build custom buttons when these cover the need.

## Opening a row

`getPath` says where a row leads. The cell of the `linkColumnId` column (`name` by default) becomes a real link: Tab and Enter from the keyboard, cmd or ctrl click and middle click for a new tab, "Open in new tab" and "Copy link address" from the context menu. A click elsewhere on the row follows the same path, in a new tab with cmd, ctrl or shift, or the middle button.

```tsx
// app/src/features/releases/components/release-overview/tables/release-table.tsx (abridged)
const router = useRouter();

const getReleasePath = (release: ReleaseManagementOverviewRelease) =>
  release.slug
    ? router.buildLocation({
        to: '/releases/$releaseSlug',
        params: { releaseSlug: release.slug },
      }).pathname
    : undefined; // no path: neither a link nor a click

<DataTable
  className="h-full"
  columns={columns}
  data={filterController.filteredData}
  getPath={getReleasePath}
  linkColumnId="version"
  bodyScrollable
/>;
```

`router.buildLocation` keeps the route typed: renaming a route breaks the build, not a link. `isRowClickable` adds a condition per row.

- `onClickRow` is for rows that open something other than a page (a dialog, a panel). Without a path there is no link and no new tab.
- Do not combine `enableRowKeyboardNavigation`, which makes the row a `role="button"`, with `getPath`: the link would end up inside a button.
- A control inside a cell must not trigger the row. `TableActions`, `TableActionButton` and the triggers of `TableJsonDialog` and `TableLinkedItemsDialog` stop the click already. Dialogs, popovers and menus opened from a cell render in a portal, and the row ignores their clicks and keys (`isEventFromRow` in `app/src/functionals/table/components/core/data-table-content.tsx`): no `stopPropagation` is needed on their content. A custom control marks itself with a `data-row-actions` attribute.

## Child rows

A row can carry child rows, listed under it once it is open: a component and its versions, under `/releases/components`. The data arrives already grouped and `getSubRows` says where the children are.

```tsx
// app/src/features/components/components/components-table.tsx (abridged)
<DataTable<ComponentCatalogEntry>
  className="h-full"
  columns={columns}
  data={groups}
  getRowId={getComponentCatalogEntryId}
  getSubRows={getComponentCatalogEntryVersions}
  // A click anywhere on a component with several versions opens them.
  isRowClickable={(entry) =>
    getComponentCatalogEntryVersions(entry) !== undefined
  }
  onClickRow={(row) => row.toggleExpanded()}
  bodyScrollable
/>
```

- Rows start collapsed. A cell places `DataTableRowExpander` to open them: it sets `aria-expanded`, and the caller provides its `label`. On a row without children it leaves an empty slot of the same width, so the column stays aligned.
- In a `cell`, `row.depth` tells a parent (`0`) from its children (`1`).
- The page size counts parents only: children always show on their parent's page.
- Give `getRowId`. An open row stays open when the data changes (a filter, a refetch) as long as `getRowId` finds it again.
- To open a row by clicking it, use `onClickRow` as above, with `isRowClickable` limited to rows that have children. The expander button does not trigger the row click.

TanStack's own `grouping` is not registered: its group rows are synthetic (their `row.original` is the first row of the group) and each column would need an aggregation function.

## A table in a card

`TableCard` is a compound component: a `Card` with a structured header and a table.

```tsx
// app/src/features/feature-flags/components/feature-flag-detail/variants-tab.tsx (abridged)
<TableCard>
  <TableCard.Header>
    <TableCard.HeaderLeading>
      <TableCard.HeaderIcon>
        <FeatureFlagIcon />
      </TableCard.HeaderIcon>
      <TableCard.HeaderHeading>
        <TableCard.HeaderTitle className="text-lg">
          {t('Pages.FeatureFlags.Detail.Variants.definition.title')}
        </TableCard.HeaderTitle>
        <TableCard.HeaderSubtitle>
          {t('Pages.FeatureFlags.Detail.Variants.definition.description')}
        </TableCard.HeaderSubtitle>
      </TableCard.HeaderHeading>
    </TableCard.HeaderLeading>
  </TableCard.Header>
  <TableCard.Table
    columns={columns}
    data={variants}
    variant="simple"
    emptyMessage={t(
      'Pages.FeatureFlags.Detail.Variants.definition.empty',
    )}
  />
</TableCard>
```

- Use `variant="simple"` inside a card or a dialog: the table drops its own border and rounded corners, so the card does not contain a second card. The variant is visual only. Pagination stays governed by the `pagination` prop.
- `TableCard.Toolbar` sits between the header and the table and takes any controls. It does not use the `filters` functional: a list that needs filter chips and advanced rules is a `FilterTableLayout`. The audit trail tab of an instance shows a toolbar with its own filters: `app/src/features/instances/components/instance-detail/tabs/audit-trail/instance-detail-audit-trail-tab.tsx`.
- `TableCard.Table` forwards a subset of the `DataTable` props: `columns`, `data`, `variant`, `emptyMessage`, `pagination`, `getPath`, `linkColumnId`, `onClickRow`, `isRowClickable`, `getRowClassName`, `tableClassName`, plus `contentClassName`. When a table in a card needs more (`getSubRows`, `getRowId`, `bodyScrollable`), put a `DataTable` in `TableCard.Content` instead.
- The composition follows the convention of [composition](./composition.md): a root and named parts, not a long list of props.

## A feed the server pages

The lists above, and the invoices of an organization, of a customer or of an instance, are read whole: the console walks the cursor of the API until it says there is no more, then filters, sorts and pages the rows itself. A feed of events does not fit that. The usage reports behind an invoice line and the usage history of an entitlement grow with every report an instance sends, and a screen wants the latest ones, not all of them. The API pages these, the screen reads a page at a time, and a button reads the next:

```tsx
// app/src/features/instances/components/instance-detail/tabs/entitlements/usage-history/usage-history-reports.tsx (abridged)
<DataTable
  columns={columns}
  data={reports}
  pagination={false}
  variant="simple"
/>
<LoadMoreFooter
  loadMoreLabel={t(
    'Pages.Customers.Instances.Detail.entitlements.history.loadMore',
  )}
  query={query}
/>
```

- **The query is infinite**, under the key the generated options give the operation (marked as a paged read), so that the invalidation helpers reach it. It is never retried: a refusal of the first page is the answer the screen shows, once.
- **`pagination={false}` and no sort.** The pager of `DataTable` pages the rows already loaded, and a column that sorts them would put the rest of the feed in the wrong place. The order is the API's.
- **"Load more", and what it does not count.** The button reads the next page and the rows already read stay where they are. It is centred under the rows, as the notifications feed draws it, and never says how many rows were read: the API does not say how many there are, and the count of a page reads as the count of the feed.
- **The states are the screen's.** A skeleton while the first page is on the way, the error with the API's own words and a Retry (a refusal of the next page is shown under the rows that were read), and an empty state. `PagedListSkeleton`, `ListEmptyState` and `LoadMoreFooter` (`app/src/domains/billing/components/paged-list/`) draw them for the feeds of the billing feature and of the instances, instead of copies. They started in the billing feature and moved up to its domain when a second feature paged a feed: see [extract late](../AI_CONTEXT.md#principles).
- **A feed in a drawer is read the same way.** The resources a per-resource entitlement holds on an instance (`app/src/features/instances/components/instance-detail/tabs/entitlements/resources/entitlement-resources-list.tsx`) are paged by cursor and read through `LoadMoreFooter` as well. The drawer is route-driven (`?resources=<entitlementSlug>`) and is left by going back to where it was opened from ([leaving the dialog](./dialog-via-route.md#leaving-the-dialog)), and the usage history it opens for one resource is `?history=` with `?resource=`, left for the drawer.
- **The period a feed covers is the API's.** The usage history of an entitlement of an instance, a drawer and not a page, keeps its period in the URL (`?from=` and `?to=` beside `?history=`, written with `replace` so that typing a day adds no history entry).

The usage reports behind an invoice line are the same shape inside cards (`app/src/features/billing/components/line-drilldown/`): the rows read are grouped by the window they counted in, one `TableCard` per window.

The timeline of a Feature (`app/src/features/feature-catalog/components/timeline/`) is a feed of this kind drawn as a list in a card, not as a table. It reads the history under an infinite query, keeps the order of the API (two entries can share an instant, so nothing sorts them), draws `PagedListSkeleton`, `ListEmptyState`, `LoadMoreFooter` and `RetryableProblem`, giving the last two its own alert, since the alert of the billing domain is worded for billing: `LoadMoreFooter` takes it as `problem` and `RetryableProblem` as `alert`, and `retryable` when the screen knows that asking again changes nothing. It keeps a keyboard in its place too: the button of `LoadMoreFooter` reads as disabled while a page is on the way and keeps the focus, and the card announces what came and takes the focus when the control that held it is gone.

## Pagination and empty states

- `DataTable` paginates by default: 10 rows a page, page sizes 10, 20, 30 and 50, and the pager appears once there is more than one page. `pagination={false}` turns it off, for a short list (`app/src/features/licenses/components/license-versions-table.tsx`). An object sets `defaultPageSize`, `pageSizeOptions` and `showPageSizeSelector` (shown by default). `pagination={{ defaultPageSize: 5 }}` is what the audit trail tab uses.
- `TableLinkedItemsDialog` never paginates: its table is `variant="simple"` with `pagination={false}`, so it stays compact and read-only. Give it a `title` and a `triggerLabel`, and a `description` when the context needs one.
- When `data` is empty, `DataTable` shows `emptyMessage`, or the `Common.noResults` translation when there is none. Pass a specific message when the empty state means something for the screen. The components table passes its own message when the catalog is empty and keeps the default one when a filter hides everything (`app/src/features/components/components/components-table.tsx`).

## Tests and stories

- Unit tests: `app/src/functionals/table/__tests__/` and `app/src/functionals/table/logic/__tests__/`.
- Stories: `app/src/functionals/table/stories/data-table.stories.tsx` (`Functionals/DataTable`) and `app/src/functionals/table/stories/table-components.stories.tsx` (`Functionals/Table`). Feature tables have their own stories next to them, such as `app/src/features/customers/components/stories/customer-table.stories.tsx`.
