import { describe, expect, it } from 'vite-plus/test';
import { calendarAxis, axisPosition } from '../calendar-axis';
import { DAY_MS, matchesRolloutState, ROLLOUT_STATES, rolloutCalendar, upcomingRollouts, utcDaysBetween } from '@/domains/flag-signals';
import { flag, FLAGS, NOW, ramp } from './calendar-fixtures';

const calendar = rolloutCalendar(FLAGS, NOW);
const row = (slug: string) => calendar.rows.find((row) => row.flag.slug === slug)!;

describe('the calendar reading', () => {
  it('has one row per dated rule and dated default, ordered by state, dates, slug and position', () => {
    expect(calendar.rows.map((row) => row.flag.slug)).toEqual(['default', 'disabled', 'half', 'partial', 'second', 'long', 'scheduled', 'complete']);
    expect(calendar.counts).toEqual({ running: 6, scheduled: 1, complete: 1 });
  });
  it('uses one predicate for the counts and the rows each count shows', () => {
    for (const state of ROLLOUT_STATES) expect(calendar.rows.filter((row) => matchesRolloutState(row, state))).toHaveLength(calendar.counts[state]);
    expect(calendar.rows.filter((row) => matchesRolloutState(row))).toHaveLength(8);
  });
  it('reads shares, UTC days, positions and rules above', () => {
    expect(row('half')).toMatchObject({ endShare: 50, days: 10, position: 1, rulesAbove: 0 });
    expect(row('long').endShare).toBeCloseTo(54.1, 1);
    expect(row('second')).toMatchObject({ position: 2, ruleCount: 2, rulesAbove: 1 });
    expect(row('scheduled')).toMatchObject({ endShare: 0, days: 11 });
    expect(row('complete')).toMatchObject({ endShare: 100, days: 32 });
    expect(row('partial').endShare).toBe(30);
    expect(row('disabled')).toMatchObject({ disabled: true, state: 'running' });
  });
  it('includes a dated default with null targetings and no condition or position', () => {
    expect(row('default')).toMatchObject({ position: null, rulesAbove: 0, condition: null, ruleCount: 0 });
    expect(rolloutCalendar([flag('no-rules', null)], NOW).rows).toEqual([]);
  });
  it('keeps fixed splits separate, including default splits', () => {
    const fixed = rolloutCalendar([FLAGS[8]!, flag('default-split', null, { default_variant: { type: 'rollout_percentage', distribution: { premium: 3, standard: 1 } } })], NOW);
    expect(fixed.rows).toEqual([]);
    expect(fixed.fixed[0]?.shares).toEqual([{ variant: 'premium', percent: 75 }, { variant: 'standard', percent: 25 }]);
    expect(fixed.fixed[1]?.position).toBeNull();
  });
  it('orders running by end, scheduled by start, complete by recent end, and same-flag ties by position', () => {
    const result = rolloutCalendar([flag('z', [ramp(2, 4)]), flag('a', [ramp(1, 4)]), flag('older', [ramp(-50, -40)]), flag('recent', [ramp(-50, -20)]), flag('running', [ramp(-1, 1), ramp(-1, 1)])], NOW);
    expect(result.rows.map((row) => [row.flag.slug, row.position])).toEqual([['running', 1], ['running', 2], ['a', 1], ['z', 1], ['recent', 1], ['older', 1]]);
  });
  it('orders reversed complete ramps by the same effective date used for their day count', () => {
    const result = rolloutCalendar([
      flag('older', [ramp(-40, -20)]),
      flag('reversed', [ramp(-7, -30)]),
      flag('recent', [ramp(-20, -5)]),
      flag('normal', [ramp(-30, -10)]),
    ], NOW);
    expect(result.rows.map((row) => [row.flag.slug, row.state, row.days])).toEqual([
      ['recent', 'complete', 5],
      ['reversed', 'complete', 7],
      ['normal', 'complete', 10],
      ['older', 'complete', 20],
    ]);
  });
  it('counts calendar days across UTC midnight and daylight saving transitions', () => {
    expect(utcDaysBetween(new Date('2026-03-29T23:59:59Z'), new Date('2026-03-30T00:00:00Z'))).toBe(1);
    expect(utcDaysBetween(new Date('2026-03-29T00:00:00Z'), new Date('2026-03-29T23:59:59Z'))).toBe(0);
    expect(utcDaysBetween(new Date('0099-12-31T23:59:59Z'), new Date('0100-01-01T00:00:00Z'))).toBe(1);
  });
});

describe('the upcoming inclusive instant window', () => {
  it('lists both events of a short ramp, excludes disabled flags, and orders by instant', () => {
    const rows = rolloutCalendar([flag('short', [ramp(1, 2)]), flag('disabled', [ramp(1, 2)], { enabled: false })], NOW).rows;
    expect(upcomingRollouts(rows, NOW).map((event) => [event.kind, event.at.getTime()])).toEqual([['starts', NOW.getTime() + DAY_MS], ['ends', NOW.getTime() + 2 * DAY_MS]]);
  });
  it('places the completion of reversed dates at the start, not at the earlier end', () => {
    const reversed = flag('reversed', [ramp(10, 1)]);
    const scheduled = rolloutCalendar([reversed], NOW);
    expect(upcomingRollouts(scheduled.rows, NOW).map((event) => [event.kind, event.at.getTime()])).toEqual([['ends', NOW.getTime() + 10 * DAY_MS]]);
    const complete = rolloutCalendar([reversed], new Date(NOW.getTime() + 11 * DAY_MS));
    expect(complete.rows[0]).toMatchObject({ state: 'complete', days: 1 });
  });
  it('includes exactly now and exactly 30 days, but not one millisecond outside', () => {
    const rules = [ramp(0, 30), ramp(-1, 31)];
    rules[1]!.start.date = new Date(NOW.getTime() - 1).toISOString();
    rules[1]!.end.date = new Date(NOW.getTime() + 30 * DAY_MS + 1).toISOString();
    const rows = rolloutCalendar([flag('bounds', rules)], NOW).rows;
    expect(upcomingRollouts(rows, NOW).map((event) => event.at.getTime())).toEqual([NOW.getTime(), NOW.getTime() + 30 * DAY_MS]);
  });
});

describe('the fixed time axis', () => {
  it('includes every row and today, with margin, even if reversed or there is no dated row', () => {
    const axis = calendarAxis(calendar.rows, NOW);
    for (const row of calendar.rows) for (const date of [row.rollout.start.date, row.rollout.end.date]) {
      expect(Date.parse(date)).toBeGreaterThan(axis.from);
      expect(Date.parse(date)).toBeLessThan(axis.to);
    }
    const empty = calendarAxis([], NOW);
    expect(axisPosition(empty, NOW.getTime())).toBe(50);
    expect(calendarAxis(rolloutCalendar([flag('reversed', [ramp(10, -10)])], NOW).rows, NOW).ticks.length).toBeGreaterThan(0);
  });
  it('uses weeks for a short range and months for a longer one', () => {
    expect(calendarAxis(rolloutCalendar([flag('short')], NOW).rows, NOW).weekly).toBe(true);
    expect(calendarAxis(calendar.rows, NOW).weekly).toBe(false);
  });
});
