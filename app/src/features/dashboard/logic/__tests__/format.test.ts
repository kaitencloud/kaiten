import { describe, expect, it } from 'vite-plus/test';
import { TEST_ZONES, useTimeZone } from '@/test-fixtures/time-zone';
import {
  compactCount,
  dayKey,
  daysSince,
  daysUntil,
  formatQuantity,
  listNames,
  percentOf,
} from '../format';

describe('percentOf', () => {
  it('reads a ratio as a whole percentage', () => {
    expect(percentOf(0.84)).toBe(84);
    expect(percentOf(0)).toBe(0);
    expect(percentOf(1)).toBe(100);
  });

  it('rounds to the nearest whole percentage', () => {
    expect(percentOf(0.8449)).toBe(84);
    expect(percentOf(0.8451)).toBe(85);
  });

  it('keeps a ratio past the limit as it is', () => {
    expect(percentOf(1.5)).toBe(150);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['NaN', Number.NaN],
  ])('has no percentage for %s, not a zero', (_label, ratio) => {
    expect(percentOf(ratio)).toBeNull();
  });
});

describe('compactCount', () => {
  it('writes the exact figure below ten thousand', () => {
    expect(compactCount(0)).toBe('0');
    expect(compactCount(1157)).toBe('1,157');
    expect(compactCount(9999)).toBe('9,999');
  });

  it('rounds to a short form from ten thousand', () => {
    expect(compactCount(10_000)).toBe('10K');
    expect(compactCount(42_913)).toBe('42.9K');
    expect(compactCount(1_250_000)).toBe('1.3M');
  });
});

describe('formatQuantity', () => {
  it('writes a whole number as it is', () => {
    expect(formatQuantity(12)).toBe('12');
    expect(formatQuantity(1234)).toBe('1,234');
    expect(formatQuantity(0)).toBe('0');
  });

  it('writes a decimal to two places at most', () => {
    expect(formatQuantity(0.5)).toBe('0.5');
    expect(formatQuantity(1.23456)).toBe('1.23');
    expect(formatQuantity(1234.5)).toBe('1,234.5');
  });
});

describe.each(TEST_ZONES)('days between two dates, in $zone', ({ zone, utcMoment }) => {
  useTimeZone(zone, utcMoment);

  const now = new Date('2026-10-07T12:00:00.000Z');

  it('is 0 for the same moment', () => {
    expect(daysUntil('2026-10-07T12:00:00.000Z', now)).toBe(0);
  });

  it('is 1 for the same time tomorrow', () => {
    expect(daysUntil('2026-10-08T12:00:00.000Z', now)).toBe(1);
  });

  it('rounds a part of a day up, ahead of now', () => {
    expect(daysUntil('2026-10-07T12:00:00.001Z', now)).toBe(1);
    expect(daysUntil('2026-10-08T12:00:00.001Z', now)).toBe(2);
    expect(daysUntil('2026-10-08T11:59:59.999Z', now)).toBe(1);
  });

  it('is negative for a date that is past', () => {
    expect(daysUntil('2026-10-05T12:00:00.000Z', now)).toBe(-2);
    expect(daysUntil('2026-09-07T12:00:00.000Z', now)).toBe(-30);
  });

  it('rounds a part of a day towards today, behind now', () => {
    // An hour ago is still today, not yesterday: Math.ceil gives -0.
    expect(daysUntil('2026-10-07T11:00:00.000Z', now)).toBeCloseTo(0, 10);
    expect(daysUntil('2026-10-06T11:00:00.000Z', now)).toBe(-1);
  });

  it('takes a Date as well as a string', () => {
    expect(daysUntil(new Date('2026-10-10T12:00:00.000Z'), now)).toBe(3);
  });

  it('counts days since as days until, turned round', () => {
    expect(daysSince('2026-10-05T12:00:00.000Z', now)).toBe(2);
    expect(daysSince('2026-10-09T12:00:00.000Z', now)).toBe(-2);
  });
});

describe('dayKey', () => {
  it('keeps the UTC day of a timestamp', () => {
    expect(dayKey('2026-10-07T23:30:00.000Z')).toBe('2026-10-07');
  });
});

describe('listNames', () => {
  it('joins names the way a sentence does, in the locale', () => {
    expect(listNames(['a', 'b', 'c'], 'en')).toBe('a, b, and c');
    expect(listNames(['a', 'b', 'c'], 'fr')).toBe('a, b et c');
  });

  it('has no conjunction for one name and none for no name', () => {
    expect(listNames(['a'], 'en')).toBe('a');
    expect(listNames([], 'en')).toBe('');
  });
});
