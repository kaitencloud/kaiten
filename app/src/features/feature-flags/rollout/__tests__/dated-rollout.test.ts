import { describe, expect, it } from 'vite-plus/test';
import { dateAtPercentage, rolloutEndShareAt, rolloutPercentageAt, rolloutServedAt, rolloutStateAt, type DatedRollout } from '../logic/flag-serving';

const from = Date.parse('2026-11-10T09:00:00.000Z');
const to = Date.parse('2026-11-30T09:00:00.000Z');
const middle = new Date((from + to) / 2);
const ramp = (start = 0, end = 100): DatedRollout => ({
  start: { variant: 'standard', percentage: start, date: new Date(from).toISOString() },
  end: { variant: 'premium', percentage: end, date: new Date(to).toISOString() },
});

describe('the end variant share at the server boundary instants', () => {
  it.each([
    [from - 1, 'scheduled', 0], [from, 'running', 20], [from + 1, 'running', 20 + 40 / (to - from)],
    [to - 1, 'running', 60 - 40 / (to - from)], [to, 'running', 60], [to + 1, 'complete', 100],
  ] as const)('at %s reads %s and %s', (instant, state, share) => {
    const now = new Date(instant);
    expect(rolloutStateAt(ramp(20, 60), now)).toBe(state);
    expect(rolloutEndShareAt(ramp(20, 60), now)).toBeCloseTo(share, 10);
  });
  it.each([from - 1, from, from + 1, middle.getTime(), to - 1, to, to + 1])('reads falling, flat and clamped ramps at %s', (instant) => {
    const now = new Date(instant);
    for (const [start, end] of [[80, 20], [40, 40], [-20, 120]] as const) {
      const expected = instant < from ? 0 : instant > to ? 100 : Math.max(0, Math.min(100, start + ((end - start) * (instant - from)) / (to - from)));
      expect(rolloutEndShareAt(ramp(start, end), now)).toBeCloseTo(expected, 10);
    }
  });
  it.each([-1, 0, 1])('reads a zero-duration ramp %s ms around its only instant', (offset) => {
    const point = { ...ramp(20, 60), end: { ...ramp(20, 60).end, date: ramp().start.date } };
    expect(rolloutEndShareAt(point, new Date(from + offset))).toBe(offset < 0 ? 0 : offset === 0 ? 60 : 100);
  });
  it('reads exactly 50 and about 54.1 percent at fixed instants', () => {
    expect(rolloutEndShareAt(ramp(), middle)).toBe(50);
    expect(rolloutEndShareAt(ramp(), new Date(from + (to - from) * 0.541))).toBeCloseTo(54.1, 10);
  });
  it('shrinks a falling ramp and clamps out-of-range percentages', () => {
    expect(rolloutEndShareAt(ramp(80, 20), middle)).toBe(50);
    expect(rolloutEndShareAt(ramp(-20, 120), new Date(from))).toBe(0);
    expect(rolloutEndShareAt(ramp(-20, 120), new Date(to))).toBe(100);
  });
  it.each([from - 1, from, from + 1, to - 1, to, to + 1])('serves an equal variant to everyone at %s', (instant) => {
    const same = { ...ramp(), end: { ...ramp().end, variant: 'standard' } };
    expect(rolloutEndShareAt(same, new Date(instant))).toBe(100);
  });
  it.each([to - 1, to, to + 1, from - 1, from, from + 1])('handles an end before start at %s', (instant) => {
    const reverse = { start: { ...ramp().start, date: new Date(to).toISOString() }, end: { ...ramp().end, date: new Date(from).toISOString() } };
    expect(rolloutServedAt(reverse, new Date(instant)).state).toBe(instant < to ? 'scheduled' : 'complete');
    expect(rolloutEndShareAt(reverse, new Date(instant))).toBe(instant < to ? 0 : 100);
  });
});

describe('the date a share is reached inside the ramp', () => {
  it.each([0, 25, 50, 75, 100])('inverts %s percent', (percent) => {
    const at = dateAtPercentage(ramp(), percent);
    expect(at?.getTime()).toBe(from + ((to - from) * percent) / 100);
    expect(rolloutPercentageAt(ramp(), at!)).toBeCloseTo(percent, 10);
  });
  it('inverts a falling ramp', () => {
    expect(dateAtPercentage(ramp(100, 0), 25)?.getTime()).toBe(from + (to - from) * 0.75);
  });
  it('finds the first instant of a clamped starting plateau', () => {
    expect(dateAtPercentage(ramp(-20, 120), 0)?.getTime()).toBe(from);
    expect(dateAtPercentage(ramp(-20, 120), 50)?.getTime()).toBe(middle.getTime());
  });
  it.each([-1, 101, NaN, Infinity])('does not invert an invalid share %s', (percent) => {
    expect(dateAtPercentage(ramp(), percent)).toBeNull();
  });
  it('has no crossing for flat, equal-variant, reversed, zero-duration or uncovered ramps', () => {
    expect(dateAtPercentage(ramp(40, 40), 40)).toBeNull();
    expect(dateAtPercentage({ ...ramp(), end: { ...ramp().end, variant: 'standard' } }, 50)).toBeNull();
    expect(dateAtPercentage({ start: ramp().end, end: ramp().start }, 50)).toBeNull();
    expect(dateAtPercentage({ ...ramp(), end: { ...ramp().end, date: ramp().start.date } }, 50)).toBeNull();
    expect(dateAtPercentage(ramp(20, 60), 10)).toBeNull();
    expect(dateAtPercentage(ramp(20, 60), 100)).toBeNull();
  });
});
