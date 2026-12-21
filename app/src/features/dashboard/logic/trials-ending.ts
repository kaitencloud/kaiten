import type { DashboardInstanceReports } from '@/api-client';
import type { InstancesBilling } from '@/domains/billing';
import {
  dateSortKey,
  type RunningTrial,
  runningTrialOf,
} from '@/domains/instance-signals';

export type TrialRow = {
  instance: DashboardInstanceReports;
  trial: RunningTrial;
  /** The subscription stops with its trial instead of going on. */
  stops: boolean;
};

/** The trials that run, the soonest to end first; one with no known end goes last. */
export function trialsEnding(
  instances: readonly DashboardInstanceReports[],
  summaryOf: InstancesBilling['summaryOf'],
  now: Date,
): TrialRow[] {
  return instances
    .flatMap((instance) => {
      const summary = summaryOf(instance.instanceSlug);
      const trial = runningTrialOf(summary, now);
      return trial
        ? [{ instance, stops: summary?.cancelAtPeriodEnd ?? false, trial }]
        : [];
    })
    .sort(
      (a, b) =>
        (dateSortKey(a.trial.endsAt) ?? Number.POSITIVE_INFINITY) -
        (dateSortKey(b.trial.endsAt) ?? Number.POSITIVE_INFINITY),
    );
}
