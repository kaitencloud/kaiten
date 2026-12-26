# `functionals/table`

The shared table building blocks: `DataTable` (on TanStack Table v9), the page
layout that pairs it with the filter toolbar, a card variant, row actions and two
dialogs for compact tables.

Import everything from `@/functionals/table`. The rules that apply to every
functional are in [functionals.md](../../../docs/01-architecture/functionals.md);
the way screens assemble a list page is in
[tables.md](../../../docs/03-patterns/tables.md).

## What it exports

| Export | Role |
| --- | --- |
| `DataTable` | The table: client-side sorting, pagination, expandable rows, row links |
| `dataTableSortableHeader(title, description?)`, `DataTableSortHeader` | A sortable column header; an optional description is its tooltip and accessible description |
| `DataTableRowExpander` | The toggle that opens a row's children (`getSubRows`) |
| `FilterTableLayout` | Page layout for a list: toolbar, filters row and table content; `columnChooser` adds the Columns button |
| `TableCard` | Card with a header, an optional toolbar and a table |
| `createActionsColumn(render)` | The right-aligned "Actions" column |
| `TableActions`, `TableActionButton` | Container and icon button (with tooltip) for row actions |
| `TableDeleteDialog`, `TableForbiddenDeleteButton` | Delete button with a confirmation dialog, and its disabled variant |
| `TableLinkedItemsDialog` | A link that opens a read-only table of related items |
| `TableJsonDialog` | A button that opens a JSON value in a dialog |
| `ColumnDef`, `Row`, `Cell`, `Column`, `TableInstance`, `DataTableProps`… | Types, see below |
| `dataTableFeatures`, `deriveDefaultSortingFromColumns`, `getColumnSortId` | Feature set and sorting helpers |

## TanStack Table v9 types

In v9 every type takes the table's feature set first. The functional binds those
types to its own features, so screens write `ColumnDef<Customer>` and import it
from `@/functionals/table`, never from `@tanstack/react-table`.

Per-column options go in `meta` (`DataTableColumnMeta`): `cellClassName`,
`headerClassName` and `defaultSort` (`'asc'` or `'desc'`: the first column that
sets it gives the table its initial sort).

## `DataTable`

```tsx
// app/src/features/customers/components/customer-table.tsx (abridged)
import {
  type ColumnDef,
  createActionsColumn,
  DataTable,
  dataTableSortableHeader,
} from '@/functionals/table';

const columns: ColumnDef<Customer>[] = [
  {
    accessorKey: 'name',
    header: dataTableSortableHeader(t('Pages.Customers.Table.Columns.name')),
  },
  // ...
  createActionsColumn<Customer>((customer) => (
    <CustomerTableActions customer={customer} />
  )),
];

<DataTable
  columns={columns}
  data={customers}
  getPath={getCustomerPath}
  bodyScrollable
/>;
```

The props are documented on `DataTableProps` (`types/data-table.types.ts`). The
ones screens reach for:

| Prop | Behaviour |
| --- | --- |
| `getPath`, `linkColumnId` | A row leads to a path. The cell of the `linkColumnId` column (default `name`) becomes a real link, and a click anywhere else on the row follows it. Modified and middle clicks open a new tab |
| `onClickRow`, `isRowClickable` | Row click handler, and which rows react. `enableRowKeyboardNavigation` adds Enter and Space |
| `pagination` | On by default (10 rows a page, page sizes 10, 20, 30, 50); the pager appears once there is more than one page. `false` turns it off; an object sets `enabled`, `defaultPageSize`, `pageSizeOptions` and `showPageSizeSelector` |
| `initialSorting` | Initial sort. Without it, the first column with `meta.defaultSort` decides |
| `getSubRows`, `getRowId` | Child rows, opened with `DataTableRowExpander`. Give `getRowId` as well, so rows stay expanded by id when the data changes. The page size counts top-level rows only |
| `variant` | `default` (bordered card look) or `simple` (borderless, for a table inside a card or dialog) |
| `bodyScrollable` | The body scrolls under a sticky header; the table fills its parent's height |
| `emptyMessage`, `getRowClassName`, `className`, `tableClassName` | Empty state and styling |

A control inside a cell must not trigger the row. `TableActions` and
`TableActionButton` stop click propagation; a custom control marks itself with a
`data-row-actions` attribute.

## `FilterTableLayout`

The layout of a list screen. It wraps a `FilterToolbarProvider` (from
[`filters`](../filters/README.md)) around its parts:

- `FilterTableLayout.Toolbar` and `.ToolbarRow` lay out the toolbar;
- `.Search` renders the pinned search input for `filterId` and the "Filter" button;
- `.Actions` holds the page actions, aligned to the right;
- `.Filters` renders the filters row;
- `.Search` takes a `trailing` control that goes on the same line after the Filter and Columns buttons (the period a page reads its standing over): the group wraps, and from `md` it takes the room the actions leave, so a control that does not fit goes to a line of its own in the group and never pushes the actions off the line (from `sm` it wraps; at 1440 px nothing wraps);
- `.Controls` holds the blocks that go with the toolbar and are neither it nor the table (counts): one stack, with the layout's gap between the blocks;
- `.Content` holds the table, the list or the grid.

**The gap is the layout's.** The gap between the toolbar and what is under it, between the blocks of `.Controls` and between them and the block before is one value, 16 px, set once in `layout/filter-table-layout.tsx`: `.Content` and `.Controls` carry it, and a page does not write it. A page passes `.Content` a class for what else it needs (`overflow-auto pr-1` on a list of cards), never a margin. `stacked` on the layout says the toolbar comes under blocks of the page (the Instances page puts its period and its counts above it): the gap above it is then the same 16 px, where under the page header or the tabs it is the layout's 24 px of top padding. The pages that choose between views with the view switch (Customers, Licenses, Feature Flags) draw the same toolbar in every view, with the same top, the same switch and the same primary button, so that nothing moves when the view changes; the e2e test `app/e2e/app/navigation/view-switch.layout.spec.ts` measures it. The parts carry `data-slot` attributes (`filter-table-toolbar`, `filter-table-controls`, `filter-table-content`) for that.

`showAdvancedOption` (advanced rules) is `false` by default. The screen builds the
controller with `useFilterBuilder` and passes it as `controller`; the customer
table above shows the full assembly.

### Choosing the columns

`columnChooser` turns on a "Columns" button beside the "Filter" button of
`.Search`: a menu with one checkbox per column the person may hide, named as
its header, and "Reset", which puts the columns back to their defaults. The
value names the table in what is stored (`instances`, `deployment-zones`):

```tsx
<FilterTableLayout columnChooser="instances" controller={filterController}>
```

- **Which columns are listed.** Every column of the `DataTable` inside whose
  header is a text: a string, or the title given to `dataTableSortableHeader`.
  The column that carries the row's link (`linkColumnId`, `name` by default)
  and the columns that set `enableHiding: false` (`createActionsColumn` does)
  are not listed and never hidden. A column whose header is not a text is not
  listed either.
- **The default** is every column shown, but a column can be hidden by default:
  it declares `meta: { hiddenByDefault: true }` on its definition, and the person
  shows it from the menu. Nothing changes until the person chooses, and the button
  reads as set (`secondary`) while the columns that show differ from their
  defaults; "Reset" is enabled then, and puts every column back to its default,
  the columns hidden by default hidden again. A `DataTable` outside a layout with
  `columnChooser` shows every column, those hidden by default included.
- **Where the choice is kept.** In a TanStack DB collection on this browser's local
  storage, like the other display choices of the console (the side navigation, the
  theme), under `kaiten:table-columns`: one record per organization and table,
  `{ id: "<organization>:<table>", hidden: [ids], shown: [ids] }` (each part of
  the id is URI-encoded), stored as `{ "s:<id>": { versionKey, data } }`. The
  record holds what the person chose explicitly, in both directions: the columns
  they hid and the columns they showed. A column's visibility is that choice if
  there is one, else the default of its column, so a column the table gains later
  takes its own default, and an id the table no longer has changes nothing. Reset
  removes the record. The tabs of a browser follow each other through the
  `storage` event. A storage that is blocked, full or unreadable gives the
  defaults, and the choice holds for the page only (`@/lib/column-choice-store`,
  over `probeLocalStorage` of `@/lib/local-storage`).
- **What was kept before.** The choice was once kept in one entry for each table,
  `kaiten:table-columns:<organization>:<table>`, holding `{ "hidden": [ids] }`. The
  first time a table is read, its entry is carried into the record as explicit
  hides and removed (`migrateLegacyColumnChoice`), once: a choice made since is
  never overwritten, and an entry that cannot be read is dropped.
- **Filters do not follow.** A hidden column keeps its filter in the Filter
  menu: the filters are declared apart from the columns (the instances filter
  on a description that has no column).
- A `DataTable` outside a layout with `columnChooser` shows every column.
- **Tests.** The store is a module singleton over `localStorage`:
  `src/__tests__/setup.ts` resets it after each test (`resetColumnVisibilityForTests`),
  and a story that draws a table with a chooser does the same in its `beforeEach`.

## `TableCard`

A compound component: a `Card` with a structured header and a table.

| Part | Role |
| --- | --- |
| `TableCard.Header` | `CardHeader`: heading and actions side by side from `sm` |
| `.HeaderLeading`, `.HeaderIcon`, `.HeaderHeading`, `.HeaderTitle`, `.HeaderSubtitle` | Left side of the header |
| `.HeaderActions` | Right side of the header |
| `.Toolbar` | Row of controls between the header and the table |
| `.Content` | `CardContent` without padding |
| `.Table` | A `DataTable` inside `.Content` (`columns`, `data`, `variant`, `pagination`, `getPath`, `onClickRow`, …) |

```tsx
// app/src/features/instances/components/instance-detail/tabs/audit-trail/instance-detail-audit-trail-tab.tsx (abridged)
<TableCard>
  <TableCard.Header>…</TableCard.Header>
  <TableCard.Toolbar>
    <Input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} />
  </TableCard.Toolbar>
  <TableCard.Table
    columns={columns}
    data={filteredEntries}
    pagination={{ defaultPageSize: 5 }}
    variant="simple"
  />
</TableCard>
```

`.Toolbar` takes any controls. It does not use the `filters` functional; use
`FilterTableLayout` when a list needs filter chips and advanced rules.

## Dialogs

- `TableLinkedItemsDialog` shows a small read-only table for the items linked to
  a cell or a counter (the releases of a component, the instances of a
  customer). Props: `columns`, `data`, `title`, `triggerLabel`, and optionally
  `description`, `emptyMessage` and `dialogWidth`. The table inside is a
  `DataTable` with `variant="simple"` and no pagination.

  ```tsx
  // app/src/features/customers/components/customer-instances-display.tsx
  <TableLinkedItemsDialog
    columns={columns}
    data={instances}
    title={t('Pages.Customers.Table.Dialogs.instancesTitle')}
    description={t('Pages.Customers.Table.Dialogs.instancesDescription')}
    triggerLabel={t('Pages.Customers.Table.instanceCount', {
      count: instances.length,
    })}
  />
  ```

- `TableJsonDialog` shows a JSON object in a dialog (`title`, `triggerAriaLabel`,
  `value`, optional `triggerLabel`, `description`, `emptyMessage`). An empty value
  renders `emptyMessage` (`-` by default) instead of a button.

## Row actions

`createActionsColumn` builds the actions column (id `actions`, not sortable).
Inside it, `TableActions` lays buttons out, `TableActionButton` is an icon
button with a tooltip (its `tooltip` is also its accessible label, unless it has
an `aria-label` of its own: the tooltip is then its accessible description, kept
out of sight beside the button because the popup is not tied to its trigger),
`TableDeleteDialog` (`name`, `onConfirm`, and optionally `title`, `description`,
`confirmDisabled`, `onOpenChange`) asks for confirmation, and
`TableForbiddenDeleteButton` (`message`, and optionally a `label` that names it)
is a disabled delete button that shows why.

## Structure

```
table/
├── components/   core/ (DataTable and its parts, dialogs), layout/ (TableCard, FilterTableLayout), actions/, column-chooser/ (the Columns button and its state)
├── logic/        feature set, sorting and pagination helpers, the choosable columns and the store of what a person chose to show or hide
├── types/        data-table.types.ts
├── stories/      Storybook
└── index.ts      public API
```
