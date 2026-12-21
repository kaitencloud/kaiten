import { describe, expect, it } from 'vite-plus/test';
import { rolloutCalendar } from '@/domains/flag-signals';
import { flag, FLAGS, NOW, ramp } from '@/test-fixtures/rollout-fixtures';
import { axisPosition, calendarAxis } from '../calendar-axis';

const calendar = rolloutCalendar(FLAGS, NOW);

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
