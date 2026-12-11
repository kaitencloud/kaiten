import type { TFunction } from 'i18next';
import {
  dateSortKey,
  type InstanceSignals,
  TermEndCell,
  termSortKey,
} from '@/domains/instance-signals';
import { lastActivityAt, STANDING_ORDER } from '@/domains/instance-standing';
import { type ColumnDef, dataTableSortableHeader } from '@/functionals/table';
import type { InstanceRow } from '../instance-table-columns';
import {
  LastActivityCell,
  NextDueCell,
  StandingCell,
  TrialEndCell,
} from './signal-cells';

const COLUMNS = 'Pages.Customers.Instances.Table.Columns';

// Dates sort in time order and an empty one goes last, whichever way the column
// is sorted. The first press sorts ascending: the soonest, the worst first.
const SORT = { sortDescFirst: false, sortUndefined: 'last' } as const;

/** The end of the license term: the instance's own, so it is there whatever else was read. */
export function termEndColumn(
  t: TFunction,
  signals: InstanceSignals,
): ColumnDef<InstanceRow> {
  return {
    ...SORT,
    accessorFn: (instance) => termSortKey(signals.rowOf(instance).term),
    cell: ({ row }) => <TermEndCell term={signals.rowOf(row.original).term} />,
    header: dataTableSortableHeader(t(`${COLUMNS}.term`, 'Term end')),
    id: 'termEnd',
  };
}

/** The dates of the subscription: they are there where the Billing column is. */
export function subscriptionDateColumns(
  t: TFunction,
  signals: InstanceSignals,
): ColumnDef<InstanceRow>[] {
  return [
    {
      ...SORT,
      accessorFn: (instance) =>
        dateSortKey(signals.rowOf(instance).trial?.endsAt),
      cell: ({ row }) => (
        <TrialEndCell row={signals.rowOf(row.original)} signals={signals} />
      ),
      header: dataTableSortableHeader(t(`${COLUMNS}.trialEnd`, 'Trial end')),
      id: 'trialEnd',
    },
    {
      ...SORT,
      accessorFn: (instance) => {
        const { nextDue } = signals.rowOf(instance);

        return dateSortKey(
          nextDue?.kind === 'pastDue' ? nextDue.since : nextDue?.at,
        );
      },
      cell: ({ row }) => (
        <NextDueCell row={signals.rowOf(row.original)} signals={signals} />
      ),
      header: dataTableSortableHeader(t(`${COLUMNS}.nextDue`, 'Next due date')),
      id: 'nextDue',
    },
  ];
}

/** The standing and the last activity: they are there where the dashboard summary can be read. */
export function standingColumns(
  t: TFunction,
  signals: InstanceSignals,
): ColumnDef<InstanceRow>[] {
  return [
    {
      ...SORT,
      accessorFn: (instance) => {
        const standing = signals.rowOf(instance).standing?.standing;
        const rank = standing ? STANDING_ORDER.indexOf(standing) : -1;

        return rank < 0 ? undefined : rank;
      },
      cell: ({ row }) => (
        <StandingCell row={signals.rowOf(row.original)} signals={signals} />
      ),
      header: dataTableSortableHeader(t(`${COLUMNS}.standing`, 'Standing')),
      id: 'standing',
    },
    {
      ...SORT,
      accessorFn: (instance) => {
        const { standing } = signals.rowOf(instance);

        return standing ? dateSortKey(lastActivityAt(standing)) : undefined;
      },
      cell: ({ row }) => (
        <LastActivityCell row={signals.rowOf(row.original)} signals={signals} />
      ),
      header: dataTableSortableHeader(
        t(`${COLUMNS}.lastActivity`, 'Last activity'),
      ),
      id: 'lastActivity',
    },
  ];
}
