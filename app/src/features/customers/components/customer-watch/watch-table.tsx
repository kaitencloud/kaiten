import { type ReactNode, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { InstanceSignals } from '@/domains/instance-signals';
import {
  type FilterFieldDefinition,
  useFilterBuilder,
} from '@/functionals/filters';
import { DataTable, FilterTableLayout } from '@/functionals/table';
import { createWatchColumns } from './watch-columns';
import type { CustomerEntry, WatchEntry } from './watch-entries';

type WatchTableProps = {
  /** The actions of the toolbar, at its right. */
  actions?: ReactNode;
  complete: boolean;
  /** What sits between the toolbar and the table: the counts. */
  controls?: ReactNode;
  /** The period the standing is read over, on the toolbar's line after the search and Columns. */
  period?: ReactNode;
  /** The customers, the most urgent first, and the instances of each one level down. */
  entries: CustomerEntry[];
  signals: InstanceSignals;
};

const getRowId = (entry: WatchEntry) => entry.id;
const getSubRows = (entry: WatchEntry) =>
  entry.kind === 'customer' ? entry.subRows : undefined;

/**
 * One row per customer, opened to list its instances. It keeps the order it is
 * given, which is the order of urgency, until a column is sorted; the search
 * matches a customer by its name. The toolbar is the page's: the search and the Columns
 * button on its left (the table has no filter beyond the name), the actions on its right.
 */
export function WatchTable({
  actions,
  complete,
  controls,
  entries,
  period,
  signals,
}: WatchTableProps) {
  const { t } = useTranslation();
  const columns = useMemo(
    () => createWatchColumns(t, signals, complete),
    [t, signals, complete],
  );
  const fields = useMemo<FilterFieldDefinition<CustomerEntry>[]>(
    () => [
      {
        accessor: (entry) => entry.watch.customer.name,
        id: 'name',
        label: t('Pages.Customers.Watch.columns.customer'),
        placeholder: t('Pages.Customers.Watch.columns.customer'),
        type: 'text',
      },
    ],
    [t],
  );
  const controller = useFilterBuilder({
    data: entries,
    debounceMs: 200,
    fields,
    pinnedFilterIds: ['name'],
    // The rows are made again whenever a read comes in: what was typed stays.
    resetOnDataChange: false,
  });

  return (
    <FilterTableLayout columnChooser="customers-watch" controller={controller}>
      <FilterTableLayout.Toolbar>
        <FilterTableLayout.ToolbarRow>
          <FilterTableLayout.Search filterId="name" trailing={period} />
          {actions}
        </FilterTableLayout.ToolbarRow>
        <FilterTableLayout.Filters />
      </FilterTableLayout.Toolbar>
      {controls ? (
        <FilterTableLayout.Controls>{controls}</FilterTableLayout.Controls>
      ) : null}
      <FilterTableLayout.Content>
        <DataTable<WatchEntry>
          bodyScrollable
          className="h-full"
          columns={columns}
          data={controller.filteredData}
          emptyMessage={
            entries.length === 0 ? t('Pages.Customers.Watch.empty') : undefined
          }
          getRowId={getRowId}
          getSubRows={getSubRows}
          initialSorting={[]}
        />
      </FilterTableLayout.Content>
    </FilterTableLayout>
  );
}
