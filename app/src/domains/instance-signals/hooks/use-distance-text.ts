import { useTranslation } from 'react-i18next';
import { calendarDaysBetween } from '../logic/days';

/**
 * A distance in calendar days, in words: "today", "in 12 days", "expired 6 days
 * ago". `days` is a distance, never negative, and `over` says it is behind us.
 */
export function useDistanceText() {
  const { t } = useTranslation();

  return (days: number, over: boolean) =>
    t(`Features.InstanceSignals.days.${over ? 'over' : 'in'}`, {
      count: days,
    });
}

/**
 * The distance from today to a date, in words. Counted on UTC days, and read
 * from `now`, which a page reads once. Whether the date is behind us is decided
 * from the instant, as `termOf` does: a moment earlier today reads "expired
 * today", and one later today reads "today".
 */
export function useDistanceFrom(now: Date) {
  const distance = useDistanceText();

  return (iso: string) => {
    const days = calendarDaysBetween(now, iso);

    return days === null
      ? null
      : distance(Math.abs(days), Date.parse(iso) <= now.getTime());
  };
}
