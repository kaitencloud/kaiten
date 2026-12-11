import type { TFunction } from 'i18next';
import {
  CUSTOMER_LEVELS,
  type InstanceSignals,
  STATUS_SEVERITY,
  termSortKey,
  dateSortKey,
  WATCH_SIGNAL_TONE,
  type WatchSignalKind,
} from '@/domains/instance-signals';
import { lastActivityAt, STANDING_ORDER } from '@/domains/instance-standing';
import { type ColumnDef, dataTableSortableHeader } from '@/functionals/table';
import {
  ActivityCell,
  CustomerNameCell,
  LevelCell,
  StandingCell,
  StatusCell,
  TermCell,
} from './watch-cells';
import { SignalBadges } from './signal-badges';
import type { WatchEntry } from './watch-entries';

const COLUMNS = 'Pages.Customers.Watch.columns';

// An empty cell sorts last, whichever way the column is sorted; the first press sorts
// from the most urgent.
const SORT = { sortDescFirst: false, sortUndefined: 'last' } as const;

/**
 * How much a row calls for, as the number of signals that call for an action and the
 * number to look at: the same weighing for a customer and for one of its instances, so
 * that the instances of an open customer sort as the customers do.
 */
const weightOfKinds = (kinds: readonly WatchSignalKind[]) => ({
  act: kinds.filter((kind) => WATCH_SIGNAL_TONE[kind] === 'act').length,
  look: kinds.filter((kind) => WATCH_SIGNAL_TONE[kind] === 'look').length,
});

// The most urgent first: what calls for an action weighs more than any number to look at.
const urgencyKey = (act: number, look: number) => -(act * 1000 + look);

const rank = <T,>(order: readonly T[], value: T | undefined) => {
  const index = value === undefined ? -1 : order.indexOf(value);

  return index < 0 ? undefined : index;
};

/** The columns of the table. The standing and the last activity are there where the summary can be read. */
export function createWatchColumns(
  t: TFunction,
  signals: InstanceSignals,
  complete: boolean,
): ColumnDef<WatchEntry>[] {
  const columns: ColumnDef<WatchEntry>[] = [
    {
      accessorFn: (entry) =>
        entry.kind === 'customer'
          ? entry.watch.customer.name
          : entry.instance.name,
      cell: ({ row }) => <CustomerNameCell row={row} />,
      header: dataTableSortableHeader(t(`${COLUMNS}.customer`, 'Customer')),
      id: 'customer',
    },
    {
      ...SORT,
      accessorFn: (entry) =>
        entry.kind === 'customer'
          ? CUSTOMER_LEVELS.indexOf(entry.watch.level)
          : undefined,
      cell: ({ row }) => <LevelCell complete={complete} entry={row.original} />,
      header: dataTableSortableHeader(t(`${COLUMNS}.level`, 'Level')),
      id: 'level',
    },
    {
      ...SORT,
      accessorFn: (entry) => {
        const { act, look } =
          entry.kind === 'customer'
            ? entry.watch.weight
            : weightOfKinds(entry.kinds);

        return act + look === 0 ? undefined : urgencyKey(act, look);
      },
      cell: ({ row }) => {
        const entry = row.original;

        return entry.kind === 'customer' ? (
          <SignalBadges complete={complete} signals={entry.watch.signals} />
        ) : (
          <SignalBadges complete={complete} kinds={entry.kinds} />
        );
      },
      header: dataTableSortableHeader(t(`${COLUMNS}.signals`, 'Signals')),
      id: 'signals',
    },
    {
      ...SORT,
      accessorFn: (entry) =>
        rank(
          STATUS_SEVERITY,
          entry.kind === 'customer'
            ? entry.watch.worstStatus
            : (entry.instance.status ?? 'HEALTHY'),
        ),
      cell: ({ row }) => <StatusCell entry={row.original} />,
      header: dataTableSortableHeader(t(`${COLUMNS}.status`, 'Worst status')),
      id: 'status',
    },
  ];
  if (signals.standing.columns) {
    columns.push({
      ...SORT,
      accessorFn: (entry) =>
        rank(
          STANDING_ORDER,
          entry.kind === 'customer'
            ? entry.watch.worstStanding?.reading.standing
            : entry.row.standing?.standing,
        ),
      cell: ({ row }) => (
        <StandingCell entry={row.original} signals={signals} />
      ),
      header: dataTableSortableHeader(
        t(`${COLUMNS}.standing`, 'Worst standing'),
      ),
      id: 'standing',
    });
  }
  columns.push({
    ...SORT,
    accessorFn: (entry) =>
      entry.kind === 'customer'
        ? entry.watch.nearestTerm
          ? Date.parse(entry.watch.nearestTerm.term.endsAt)
          : undefined
        : termSortKey(entry.row.term),
    cell: ({ row }) => <TermCell entry={row.original} />,
    header: dataTableSortableHeader(t(`${COLUMNS}.term`, 'Nearest term end')),
    id: 'term',
  });
  if (signals.standing.columns) {
    columns.push({
      ...SORT,
      accessorFn: (entry) => {
        if (entry.kind === 'customer') {
          return dateSortKey(entry.watch.lastActivity?.at);
        }

        return entry.row.standing
          ? dateSortKey(lastActivityAt(entry.row.standing))
          : undefined;
      },
      cell: ({ row }) => (
        <ActivityCell entry={row.original} signals={signals} />
      ),
      header: dataTableSortableHeader(
        t(`${COLUMNS}.activity`, 'Last activity'),
      ),
      id: 'activity',
    });
  }

  return columns;
}
