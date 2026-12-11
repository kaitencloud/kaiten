import { calendarDaysBetween, SOON_DAYS } from './days';

/**
 * Where the term of an instance's license stands against today. Three cases are
 * kept apart: a term with no end date (open-ended), one that is over (expired) and
 * one still to run (future, which is `soon` when it ends in 30 days or fewer).
 * The end is exclusive, in UTC: the term is over from the instant it names.
 */
export type InstanceTerm =
  | { kind: 'open' }
  | { kind: 'expired'; endsAt: string; days: number }
  | { kind: 'future'; endsAt: string; days: number; soon: boolean };

/**
 * `days` is a distance in calendar days (UTC), never negative: how long ago an
 * expired term ended, or how far off a future one ends. A term that ended earlier
 * today is expired, 0 days ago; one that ends later today is future, in 0 days.
 */
export function termOf(
  endsAt: string | null | undefined,
  now: Date,
): InstanceTerm {
  const days = endsAt ? calendarDaysBetween(now, endsAt) : null;
  if (!endsAt || days === null) {
    return { kind: 'open' };
  }
  if (Date.parse(endsAt) <= now.getTime()) {
    return { kind: 'expired', endsAt, days: Math.abs(days) };
  }

  return { kind: 'future', endsAt, days, soon: days <= SOON_DAYS };
}

/** The term as a number to sort by: its end in time, `undefined` for one with no end. */
export function termSortKey(term: InstanceTerm): number | undefined {
  return term.kind === 'open' ? undefined : Date.parse(term.endsAt);
}
