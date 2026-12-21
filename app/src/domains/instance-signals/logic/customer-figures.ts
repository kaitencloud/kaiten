import { type Standing, STANDING_ORDER } from '@/domains/instance-standing';
import {
  countSignal,
  type InstanceSignalRow,
  type SignalInstance,
  type SignalReads,
} from './signals';
import type { InstanceTerm } from './term';

type DatedTerm = Exclude<InstanceTerm, { kind: 'open' }>;

/**
 * The figures of one customer's page, cut out of what the console reads for every
 * instance of the organization: nothing is read for the customer alone. A figure
 * whose read is missing is null, not zero.
 */
export type CustomerFigures<T extends SignalInstance> = {
  instances: number;
  /** The instances in each standing; null when the summary was not read. */
  standings: Record<Standing, number> | null;
  /** The instance whose term ends first, over or not: the most overdue one, else the next to end. */
  nearestTerm: { instance: T; term: DatedTerm } | null;
  /** Trials running; null when billing was not read. */
  trials: number | null;
  /**
   * The trial that ends next: the first of those whose end is still to come, and
   * only when none is, the one that ended longest ago (`over`), since a trial whose
   * end has passed is still on trial until its subscription changes.
   */
  nextTrialEnd: { instance: T; endsAt: string; over: boolean } | null;
  /** Subscriptions past due; null when billing was not read. */
  pastDue: number | null;
};

const byDate = (left: string, right: string) =>
  Date.parse(left) - Date.parse(right);

/**
 * `instances` are the customer's own; `rowOf` gives the signals of one, and
 * `reads` says which of the other reads are in.
 */
export function customerFigures<T extends SignalInstance>(
  instances: readonly T[],
  rowOf: (instance: T) => InstanceSignalRow,
  reads: SignalReads,
): CustomerFigures<T> {
  const rows = instances.map((instance) => ({
    instance,
    row: rowOf(instance),
  }));
  const signals = rows.map(({ row }) => row);
  const dated = rows.flatMap(({ instance, row }) =>
    row.term.kind === 'open' ? [] : [{ instance, term: row.term }],
  );
  const trialEnds = rows.flatMap(({ instance, row }) =>
    row.trial?.endsAt
      ? [{ instance, endsAt: row.trial.endsAt, over: row.trial.over }]
      : [],
  );
  const byEnd = (left: { endsAt: string }, right: { endsAt: string }) =>
    byDate(left.endsAt, right.endsAt);
  const nextTrialEnd =
    trialEnds.filter((trial) => !trial.over).sort(byEnd)[0] ??
    [...trialEnds].sort(byEnd)[0] ??
    null;

  return {
    instances: instances.length,
    standings: reads.standing
      ? (Object.fromEntries(
          STANDING_ORDER.map((standing) => [
            standing,
            signals.filter((row) => row.standing?.standing === standing).length,
          ]),
        ) as Record<Standing, number>)
      : null,
    nearestTerm:
      [...dated].sort((left, right) =>
        byDate(left.term.endsAt, right.term.endsAt),
      )[0] ?? null,
    trials: reads.billing ? countSignal(signals, 'trial') : null,
    nextTrialEnd,
    pastDue: reads.billing ? countSignal(signals, 'pastDue') : null,
  };
}
