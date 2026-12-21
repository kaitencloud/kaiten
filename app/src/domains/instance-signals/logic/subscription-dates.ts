import type { InstancesBilling } from '@/domains/billing';

/** What a list of instances knows of one subscription (`InstancesBilling.summaryOf`). */
export type SubscriptionSummary = NonNullable<
  ReturnType<InstancesBilling['summaryOf']>
>;

/**
 * A trial that is running. Its end is null when the API sent none; `over` says the
 * end has passed, the subscription still being on trial.
 */
export type RunningTrial = { endsAt: string | null; over: boolean };

/**
 * The next date a subscription bills or stops on, or since when it is unpaid:
 * the end of the period of an active subscription (a renewal, or the end of the
 * subscription when it is set to cancel at the period's end), or the date a
 * subscription went past due.
 */
export type NextDue =
  | { kind: 'renewal' | 'cancellation'; at: string }
  | { kind: 'pastDue'; since: string | null };

export function runningTrialOf(
  summary: SubscriptionSummary | null,
  now: Date,
): RunningTrial | null {
  if (summary?.status !== 'TRIAL') {
    return null;
  }
  const endsAt = summary.trialEndsAt ?? null;

  // Decided from the instant, as a term is: the end is exclusive.
  return {
    endsAt,
    over: endsAt !== null && Date.parse(endsAt) <= now.getTime(),
  };
}

export function nextDueOf(summary: SubscriptionSummary | null): NextDue | null {
  if (!summary) {
    return null;
  }
  if (summary.status === 'PAST_DUE') {
    return { kind: 'pastDue', since: summary.pastDueSince ?? null };
  }
  if (summary.status === 'ACTIVE' && summary.currentPeriodEnd) {
    return {
      kind: summary.cancelAtPeriodEnd ? 'cancellation' : 'renewal',
      at: summary.currentPeriodEnd,
    };
  }

  return null;
}

/** A date to sort by, `undefined` for none, which sorts last. */
export function dateSortKey(iso: string | null | undefined) {
  const at = iso ? Date.parse(iso) : Number.NaN;

  return Number.isNaN(at) ? undefined : at;
}
