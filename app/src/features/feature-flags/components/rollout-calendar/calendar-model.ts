import type { FeatureFlag } from '@/api-client';
import {
  distributionShares,
  rolloutEndShareAt,
  rolloutStateAt,
  type DatedRollout,
  type RolloutState,
  type VariantShare,
} from '../../rollout/logic/flag-serving';

export const ROLLOUT_STATES = ['running', 'scheduled', 'complete'] as const;
export const DAY_MS = 86_400_000;

export type CalendarSource = {
  key: string;
  flag: FeatureFlag;
  name: string | null;
  position: number | null;
  ruleCount: number;
  rulesAbove: number;
  condition: string | null;
  disabled: boolean;
};
export type CalendarRow = CalendarSource & {
  rollout: DatedRollout;
  state: RolloutState;
  endShare: number;
  days: number;
};
export type FixedSplit = CalendarSource & { shares: VariantShare[] };
export type RolloutCalendarData = {
  now: Date;
  rows: CalendarRow[];
  fixed: FixedSplit[];
  counts: Record<RolloutState, number>;
};

/** Whole calendar days, independent of local time and daylight saving changes. */
export function utcDaysBetween(from: Date, to: Date): number {
  return (
    Math.floor(to.getTime() / DAY_MS) - Math.floor(from.getTime() / DAY_MS)
  );
}

export function matchesRolloutState(
  row: CalendarRow,
  state?: RolloutState,
): boolean {
  return state === undefined || row.state === state;
}

function completionTime(rollout: DatedRollout): number {
  return Math.max(Date.parse(rollout.start.date), Date.parse(rollout.end.date));
}

function compareRows(a: CalendarRow, b: CalendarRow): number {
  const state =
    ROLLOUT_STATES.indexOf(a.state) - ROLLOUT_STATES.indexOf(b.state);
  const date = (row: CalendarRow) =>
    row.state === 'complete'
      ? completionTime(row.rollout)
      : Date.parse(
          row.state === 'scheduled'
            ? row.rollout.start.date
            : row.rollout.end.date,
        );
  const byDate = (date(a) - date(b)) * (a.state === 'complete' ? -1 : 1);
  return (
    state ||
    byDate ||
    ((a.flag.slug ?? '') < (b.flag.slug ?? '')
      ? -1
      : (a.flag.slug ?? '') > (b.flag.slug ?? '')
        ? 1
        : 0) ||
    (a.position ?? a.ruleCount + 1) - (b.position ?? b.ruleCount + 1)
  );
}

/** Reads configuration only; neither conditions nor instances are evaluated. */
export function rolloutCalendar(
  flags: readonly FeatureFlag[],
  now: Date,
): RolloutCalendarData {
  const rows: CalendarRow[] = [];
  const fixed: FixedSplit[] = [];
  for (const flag of flags) {
    const rules = flag.targetings ?? [];
    const sources = [...rules, flag.default_variant];
    sources.forEach((source, index) => {
      const isDefault = index === rules.length;
      const base: CalendarSource = {
        key: flag.id + ':' + (isDefault ? 'default' : index),
        flag,
        name: !isDefault && 'name' in source ? source.name : null,
        position: isDefault ? null : index + 1,
        ruleCount: rules.length,
        rulesAbove: isDefault ? 0 : index,
        condition: !isDefault && 'rule' in source ? source.rule : null,
        disabled: !flag.enabled,
      };
      if (source.type === 'rollout_date') {
        const state = rolloutStateAt(source, now);
        const date = new Date(
          state === 'scheduled' ? source.start.date : completionTime(source),
        );
        rows.push({
          ...base,
          rollout: source,
          state,
          endShare: rolloutEndShareAt(source, now),
          days:
            state === 'complete'
              ? utcDaysBetween(date, now)
              : utcDaysBetween(now, date),
        });
      } else if (source.type === 'rollout_percentage') {
        fixed.push({
          ...base,
          shares: distributionShares(source.distribution),
        });
      }
    });
  }
  rows.sort(compareRows);
  return {
    now,
    rows,
    fixed,
    counts: {
      running: rows.filter((row) => matchesRolloutState(row, 'running')).length,
      scheduled: rows.filter((row) => matchesRolloutState(row, 'scheduled'))
        .length,
      complete: rows.filter((row) => matchesRolloutState(row, 'complete'))
        .length,
    },
  };
}

export type UpcomingEvent = {
  row: CalendarRow;
  kind: 'starts' | 'ends';
  at: Date;
};

/** Includes both instants of the 30-day window, and both events of a short ramp. */
export function upcomingRollouts(
  rows: readonly CalendarRow[],
  now: Date,
): UpcomingEvent[] {
  const limit = now.getTime() + 30 * DAY_MS;
  const events: UpcomingEvent[] = [];
  for (const row of rows) {
    if (row.disabled) continue;
    for (const kind of ['starts', 'ends'] as const) {
      const start = Date.parse(row.rollout.start.date);
      const end = Date.parse(row.rollout.end.date);
      // Reversed dates never enter running: at the start they serve the end variant.
      if (kind === 'starts' && end < start) continue;
      const at = new Date(
        kind === 'starts' ? start : completionTime(row.rollout),
      );
      if (at.getTime() >= now.getTime() && at.getTime() <= limit)
        events.push({ row, kind, at });
    }
  }
  return events.sort(
    (a, b) =>
      a.at.getTime() - b.at.getTime() ||
      compareRows(a.row, b.row) ||
      (a.kind === 'starts' ? -1 : 1),
  );
}
