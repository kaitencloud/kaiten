import { describe, expect, it } from 'vite-plus/test';
import type { DefaultVariant, FeatureFlag } from '@/api-client';
import { distributionShares, flagLadder, rolloutPercentageAt, rolloutServedAt, rolloutStateAt, servingAt, variantsServedBy, type DatedRollout } from '../logic/flag-serving';

const ramp: DatedRollout = {
  start: { variant: 'old', percentage: 20, date: '2026-11-10T09:00:00.000Z' },
  end: { variant: 'new', percentage: 60, date: '2026-11-30T09:00:00.000Z' },
};
const middle = new Date('2026-11-20T09:00:00.000Z');
const flag: FeatureFlag = {
  id: 'flag', slug: 'flag', name: 'Flag', type: 'string', description: null, enabled: true,
  metadata: {}, event_name: '', variants: [], default_variant: { type: 'basic', value: 'old' },
  targetings: [
    { type: 'basic', name: 'First', rule: 'context.pilot', variant: 'new' },
    { type: 'rollout_date', name: 'Second', rule: 'true', ...ramp },
    { type: 'basic', name: 'Third', rule: 'true', variant: 'old' },
  ],
};

describe('dated serving, matching the server boundary instants', () => {
  it.each([
    [Date.parse(ramp.start.date) - 1, 'scheduled', 20, 0],
    [Date.parse(ramp.start.date), 'running', 20, 20],
    [Date.parse(ramp.start.date) + 1, 'running', 20 + 40 / (20 * 86400000), 20 + 40 / (20 * 86400000)],
    [middle.getTime(), 'running', 40, 40],
    [Date.parse(ramp.end.date) - 1, 'running', 60 - 40 / (20 * 86400000), 60 - 40 / (20 * 86400000)],
    [Date.parse(ramp.end.date), 'running', 60, 60],
    [Date.parse(ramp.end.date) + 1, 'complete', 60, 100],
  ] as const)('at %s is %s with percentage %s and end share %s', (instant, state, percentage, endShare) => {
    const now = new Date(instant);
    expect(rolloutStateAt(ramp, now)).toBe(state);
    expect(rolloutPercentageAt(ramp, now)).toBeCloseTo(percentage, 10);
    const serving = rolloutServedAt(ramp, now);
    expect(serving.state).toBe(state);
    expect(serving.shares.find((share) => share.variant === 'new')?.percent ?? 0).toBeCloseTo(endShare, 10);
    expect(serving.shares.reduce((sum, share) => sum + share.percent, 0)).toBe(100);
  });
  it('clamps percentages and drops zero shares', () => {
    const full = { start: { ...ramp.start, percentage: -10 }, end: { ...ramp.end, percentage: 140 } };
    expect(rolloutServedAt(full, new Date(ramp.start.date)).shares).toEqual([{ variant: 'old', percent: 100 }]);
    expect(rolloutServedAt(full, new Date(ramp.end.date)).shares).toEqual([{ variant: 'new', percent: 100 }]);
  });
  it('uses the end percentage at equal dates, then serves the end to everyone', () => {
    const point = { start: { ...ramp.start, date: ramp.end.date }, end: ramp.end };
    expect(rolloutServedAt(point, new Date(ramp.end.date))).toMatchObject({ state: 'running', percentage: 60 });
    expect(rolloutServedAt(point, new Date(Date.parse(ramp.end.date) + 1)).shares).toEqual([{ variant: 'new', percent: 100 }]);
  });
  it.each([ramp.start.date, middle.toISOString(), ramp.end.date])('merges identical variants at %s', (date) => {
    const same = { start: { ...ramp.start, variant: 'one' }, end: { ...ramp.end, variant: 'one' } };
    expect(rolloutServedAt(same, new Date(date)).shares).toEqual([{ variant: 'one', percent: 100 }]);
  });
});

describe('weighted splits', () => {
  it('normalises only positive weights, in name order, not size order', () => {
    expect(distributionShares({ z: 3, a: 1, zero: 0, negative: -1 })).toEqual([
      { variant: 'a', percent: 25 }, { variant: 'z', percent: 75 },
    ]);
  });
  it.each<Record<string, number>>([{}, { a: 0 }, { a: -5, b: 0 }])('has no outcome without a positive weight: %j', (distribution) => {
    expect(distributionShares(distribution)).toEqual([]);
  });
});

describe('the ordered rule reading', () => {
  it('preserves all conditional rules and ends with the default, without evaluating CEL', () => {
    const ladder = flagLadder(flag, middle);
    expect(ladder.evaluated).toBe(true);
    expect(ladder.rungs.map((rung) => [rung.position, rung.rule.name, rung.serving.kind])).toEqual([
      [1, 'First', 'single'], [2, 'Second', 'dated'], [3, 'Third', 'single'],
    ]);
    expect(ladder.rungs[1]?.skipped).toBe(false);
    expect(ladder.fallback).toEqual({ kind: 'single', variant: 'old' });
  });
  it('marks disabled rules not evaluated, with the default still served', () => {
    const ladder = flagLadder({ ...flag, enabled: false }, middle);
    expect(ladder.evaluated).toBe(false);
    expect(ladder.rungs.every((rung) => !rung.evaluated)).toBe(true);
    expect(ladder.fallback).toEqual({ kind: 'single', variant: 'old' });
  });
  it.each([null, []])('has only a default with no rules: %j', (targetings) => {
    expect(flagLadder({ ...flag, targetings }, middle).rungs).toEqual([]);
  });
  it('marks only a weightless rule skipped, never a dated rollout', () => {
    const ladder = flagLadder({ ...flag, targetings: [
      { type: 'rollout_percentage', name: 'Empty', rule: 'true', distribution: { old: 0 } },
      ...(flag.targetings ?? []),
    ] }, middle);
    expect(ladder.rungs.map((rung) => rung.skipped)).toEqual([true, false, false, false]);
  });
  it.each<DefaultVariant>([
    { type: 'basic', value: 'old' },
    { type: 'rollout_percentage', distribution: { old: 1, new: 3 } },
    { type: 'rollout_date', ...ramp },
  ])('reads default strategy %j just like a rule', (default_variant) => {
    expect(flagLadder({ ...flag, default_variant }, middle).fallback).toEqual(servingAt(default_variant, middle));
    expect(flagLadder({ ...flag, default_variant, enabled: false }, middle).fallback).toEqual(servingAt(default_variant, middle));
  });
  it('reads potential variants over the whole lifetime, not only today', () => {
    expect(variantsServedBy({ type: 'rollout_date', ...ramp })).toEqual(['old', 'new']);
    expect(variantsServedBy({ type: 'rollout_percentage', distribution: { z: 0, b: 1, a: 1 } })).toEqual(['a', 'b']);
  });
});
