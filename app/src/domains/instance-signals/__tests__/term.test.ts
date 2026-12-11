import { describe, expect, it } from 'vite-plus/test';
import { calendarDaysBetween } from '../logic/days';
import { termFacetOf } from '../logic/signals';
import { termOf, termSortKey } from '../logic/term';

const NOW = new Date('2026-10-07T12:00:00.000Z');

const days = (count: number, from = NOW) =>
  new Date(from.getTime() + count * 86_400_000).toISOString();

describe('calendarDaysBetween', () => {
  it('counts the days of the calendar in UTC, not the hours', () => {
    // 23:59 UTC to 00:01 UTC the next day is one day, though two minutes.
    expect(
      calendarDaysBetween(
        new Date('2026-10-07T23:59:00Z'),
        '2026-10-08T00:01:00Z',
      ),
    ).toBe(1);
    expect(
      calendarDaysBetween(
        new Date('2026-10-07T00:01:00Z'),
        '2026-10-07T23:59:00Z',
      ),
    ).toBe(0);
    expect(
      calendarDaysBetween(
        new Date('2026-10-07T00:01:00Z'),
        '2026-10-06T23:59:00Z',
      ),
    ).toBe(-1);
  });

  it('reads a date that is not one as none', () => {
    expect(calendarDaysBetween(NOW, 'not a date')).toBeNull();
  });
});

describe('termOf', () => {
  it('has three cases: no end date, over, and still to run', () => {
    expect(termOf(null, NOW)).toEqual({ kind: 'open' });
    expect(termOf(undefined, NOW)).toEqual({ kind: 'open' });
    expect(termOf('', NOW)).toEqual({ kind: 'open' });
    expect(termOf('garbage', NOW)).toEqual({ kind: 'open' });
    expect(termOf(days(-6), NOW)).toEqual({
      days: 6,
      endsAt: days(-6),
      kind: 'expired',
    });
    expect(termOf(days(18), NOW)).toEqual({
      days: 18,
      endsAt: days(18),
      kind: 'future',
      soon: true,
    });
  });

  it('is soon at thirty days and not at thirty-one', () => {
    expect(termOf(days(30), NOW)).toMatchObject({ days: 30, soon: true });
    expect(termOf(days(31), NOW)).toMatchObject({ days: 31, soon: false });
  });

  it('is over from the instant the term ends, the end being exclusive', () => {
    expect(termOf(NOW.toISOString(), NOW)).toMatchObject({
      days: 0,
      kind: 'expired',
    });
    expect(termOf('2026-10-07T11:59:59.999Z', NOW)).toMatchObject({
      days: 0,
      kind: 'expired',
    });
    // Later today it is still to run, in no days.
    expect(termOf('2026-10-07T12:00:00.001Z', NOW)).toMatchObject({
      days: 0,
      kind: 'future',
      soon: true,
    });
  });

  it('counts a term that ended on a day gone by in days, whatever the hour', () => {
    const lateEvening = new Date('2026-10-07T23:30:00Z');

    expect(termOf('2026-10-06T00:00:00Z', lateEvening)).toMatchObject({
      days: 1,
      kind: 'expired',
    });
    expect(termOf('2026-10-08T00:00:00Z', lateEvening)).toMatchObject({
      days: 1,
      kind: 'future',
    });
  });
});

describe('termSortKey', () => {
  it('is the end in time, and nothing for a term with none, which sorts last', () => {
    expect(termSortKey(termOf(days(5), NOW))).toBe(Date.parse(days(5)));
    expect(termSortKey(termOf(days(-5), NOW))).toBe(Date.parse(days(-5)));
    expect(termSortKey(termOf(null, NOW))).toBeUndefined();
  });
});

describe('termFacetOf', () => {
  const facet = (endsAt: string | null) =>
    termFacetOf({
      instanceSlug: 'a',
      nextDue: null,
      standing: null,
      term: termOf(endsAt, NOW),
      trial: null,
    });

  it('tells expired, soon, later and open apart', () => {
    expect(facet(days(-1))).toBe('expired');
    expect(facet(days(30))).toBe('soon');
    expect(facet(days(31))).toBe('later');
    expect(facet(null)).toBe('open');
  });
});
