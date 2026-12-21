import type { FeatureFlag, Voucher } from '@/api-client';
import {
  compareAttention,
  type FlagEvaluation,
  type FlagReading,
  readFlag,
  rolloutCalendar,
  type SignalKind,
} from '@/domains/flag-signals';

// What leaves something to clean up or to fix. The other signals (disabled, no rule,
// a rollout under way, a voucher) describe a flag and ask for nothing.
const REVIEW_SIGNALS: readonly SignalKind[] = [
  'never-evaluated',
  'rollout-complete',
  'names-license-version',
  'unused-variant',
];

type FlagsContext = {
  evaluationOf?: (slug: string) => FlagEvaluation | undefined;
  locale: string;
  now: Date;
  /** Null where there may be some that could not be read. */
  vouchers: readonly Voucher[] | null;
};

/** The flags with something to clean up or to fix, ranked as the flags page ranks them. */
export function flagsToReview(
  flags: readonly FeatureFlag[],
  { evaluationOf, locale, now, vouchers }: FlagsContext,
): FlagReading[] {
  return flags
    .map((flag) =>
      readFlag({
        evaluation: evaluationOf?.(flag.slug ?? ''),
        flag,
        now,
        vouchers: vouchers ?? [],
      }),
    )
    .sort((a, b) => compareAttention(a, b, locale))
    .flatMap((reading) => {
      const signals = reading.signals.filter(
        (signal) =>
          REVIEW_SIGNALS.includes(signal) &&
          // A voucher nobody could read may serve it: never ask to remove it.
          (signal !== 'unused-variant' || vouchers !== null),
      );
      return signals.length > 0 ? [{ ...reading, signals }] : [];
    });
}

/**
 * The dated rollouts that apply, under way then to come. A flag that is off skips its
 * rules, and still serves its default.
 */
export const liveRollouts = (flags: readonly FeatureFlag[], now: Date) =>
  rolloutCalendar(flags, now).rows.filter(
    (row) =>
      row.state !== 'complete' && (!row.disabled || row.position === null),
  );
