import { DAY_MS, type CalendarRow } from '@/domains/flag-signals';

export type CalendarAxis = {
  from: number;
  to: number;
  ticks: number[];
  weekly: boolean;
};

/** The full collection owns the scale; neither a state nor a name filter moves it. */
export function calendarAxis(
  rows: readonly CalendarRow[],
  now: Date,
): CalendarAxis {
  const dates = [
    now.getTime(),
    ...rows.flatMap((row) => [
      Date.parse(row.rollout.start.date),
      Date.parse(row.rollout.end.date),
    ]),
  ].filter(Number.isFinite);
  const earliest = Math.min(...dates);
  const latest = Math.max(...dates);
  const margin = Math.max(3 * DAY_MS, (latest - earliest) * 0.05);
  const from = earliest - margin;
  const to = latest + margin;
  const weekly = to - from < 62 * DAY_MS;
  const cursor = new Date(from);
  cursor.setUTCHours(0, 0, 0, 0);
  if (weekly)
    cursor.setUTCDate(cursor.getUTCDate() + ((8 - cursor.getUTCDay()) % 7));
  else {
    cursor.setUTCDate(1);
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  const ticks: number[] = [];
  // Keep extreme, unvalidated date ranges readable without an unbounded tick list.
  const months = (to - from) / (30 * DAY_MS);
  const monthStep = Math.max(1, Math.ceil(months / 80));
  while (cursor.getTime() <= to && ticks.length < 80) {
    ticks.push(cursor.getTime());
    if (weekly) cursor.setUTCDate(cursor.getUTCDate() + 7);
    else cursor.setUTCMonth(cursor.getUTCMonth() + monthStep);
  }
  return { from, to, ticks, weekly };
}

export function axisPosition(axis: CalendarAxis, instant: number): number {
  return Math.max(
    0,
    Math.min(100, (100 * (instant - axis.from)) / (axis.to - axis.from)),
  );
}
