import { type ReactNode, useMemo } from 'react';
import { useInstancesBilling } from '@/domains/billing';
import { useInstancesWithRelations } from '@/domains/customer-management';
import {
  type CustomerLevel,
  StandingPeriodControl,
  useInstanceSignals,
  watchCustomers,
} from '@/domains/instance-signals';
import {
  type CustomersWatchSearch,
  DEFAULT_WATCH_SEARCH,
} from '../../schemas/customers-watch-search.schema';
import { toEntries } from './watch-entries';
import { WatchCounts } from './watch-counts';
import { WatchTable } from './watch-table';

type CustomerWatchViewProps = {
  /** The actions of the toolbar, at its right: the page's, the same in every view. */
  actions?: ReactNode;
  /** Writes a change of the period or of the level to the URL, which the page follows. */
  onSearchChange?: (change: Partial<CustomersWatchSearch>) => void;
  search?: CustomersWatchSearch;
};

/**
 * The customers to watch, a view of the Customers page: one row per customer, from the
 * signals of its instances gathered, the most urgent first. The toolbar carries the search
 * of the table and its Columns button; below it, the period the standing is read over and the
 * counts, then the table. It reads what the list of instances reads and nothing more: the
 * instances, their subscriptions where billing is read, and the standing of the dashboard
 * summary where it is.
 */
export function CustomerWatchView({
  actions,
  onSearchChange,
  search = DEFAULT_WATCH_SEARCH,
}: CustomerWatchViewProps) {
  const { data } = useInstancesWithRelations();
  const instances = useMemo(() => data?.instances?.items ?? [], [data]);
  const billing = useInstancesBilling();
  const signals = useInstanceSignals({ billing, range: search.range });
  const watch = useMemo(
    () => watchCustomers(instances, signals.rowOf, signals.reads),
    [instances, signals],
  );
  // The counts read every customer; the table is narrowed to the level pressed, by
  // the level that counts it.
  const entries = useMemo(
    () =>
      toEntries(
        search.level
          ? watch.rows.filter((row) => row.level === search.level)
          : watch.rows,
        signals.rowOf,
      ),
    [search.level, signals, watch.rows],
  );

  return (
    <WatchTable
      actions={actions}
      complete={watch.complete}
      controls={
        <>
          {signals.standing.canChoosePeriod ? (
            <StandingPeriodControl
              isPending={signals.standing.isRefreshing}
              onChange={(range) => onSearchChange?.({ range })}
              value={search.range}
              window={signals.standing.window}
            />
          ) : null}
          <WatchCounts
            active={search.level as CustomerLevel | undefined}
            complete={watch.complete}
            counts={watch.counts}
            onChange={(level) => onSearchChange?.({ level })}
          />
        </>
      }
      entries={entries}
      signals={signals}
    />
  );
}
