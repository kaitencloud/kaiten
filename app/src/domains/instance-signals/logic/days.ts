export const DAY_MS = 86_400_000;

/** A term ends "soon" when it ends in this many days or fewer. */
export const SOON_DAYS = 30;

/**
 * Calendar days from `now` to `iso`, counted on UTC days whatever the zone of the
 * machine: 0 for a moment of the same UTC day, 1 for the next, negative once the
 * date is on a day gone by. `null` for a date that does not read as one.
 */
export function calendarDaysBetween(
  now: Date | number,
  iso: string,
): number | null {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) {
    return null;
  }

  return (
    Math.floor(at / DAY_MS) -
    Math.floor((now instanceof Date ? now.getTime() : now) / DAY_MS)
  );
}
