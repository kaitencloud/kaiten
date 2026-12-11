import { describe, expect, it } from 'vite-plus/test';
import { getUsageOutlook, projectUsage, warningBoundary, type UsageProjectionInput } from '..';

const base: UsageProjectionInput = {
  used: 600, limit: 1000, aggregationMethod: 'SUM',
  windowStart: '2026-11-01T00:00:00.000Z', windowEnd: '2026-12-01T00:00:00.000Z',
  now: Date.parse('2026-11-11T00:00:00.000Z'),
};

describe('projectUsage', () => {
  it('uses the average of this window, with 13 whole days left after crossing', () => {
    expect(projectUsage(base)).toEqual({ kind: 'pace', perDay: 60, grant: { kind: 'ON', at: '2026-11-17T16:00:00.000Z', daysBeforeReset: 13 }, ceiling: null, resetsAt: base.windowEnd });
  });
  it('holds until reset when the grant is crossed at or after the exclusive end', () => {
    expect(projectUsage({ ...base, used: 100 })).toMatchObject({ grant: { kind: 'AFTER_RESET' } });
    expect(projectUsage({ ...base, used: 600, limit: 1800 })).toMatchObject({ grant: { kind: 'AFTER_RESET' } });
  });
  it('keeps a reached grant and the next ceiling', () => {
    expect(projectUsage({ ...base, used: 1050, limitCapExceededOveragePercent: 10 })).toMatchObject({ grant: { kind: 'REACHED' }, ceiling: { kind: 'ON' } });
  });
  it('counts no whole day when crossing inside the last day', () => {
    expect(projectUsage({ ...base, used: 990, now: Date.parse('2026-11-30T12:00:00Z') })).toMatchObject({ grant: { kind: 'ON', daysBeforeReset: 0 } });
  });
  it.each(['COUNT', 'SUM', 'AVERAGE', 'MIN', 'MAX', 'LATEST'] as const)('only projects additive %s', (aggregationMethod) => {
    expect(projectUsage({ ...base, aggregationMethod }).kind).toBe(['SUM', 'COUNT'].includes(aggregationMethod) ? 'pace' : 'none');
  });
  it('can project once 24 hours have elapsed, including at 47 hours', () => {
    expect(projectUsage({ ...base, now: Date.parse('2026-11-02T00:00:00Z') }).kind).toBe('pace');
    expect(projectUsage({ ...base, now: Date.parse('2026-11-02T23:00:00Z') }).kind).toBe('pace');
  });
  it('does not assume an unknown aggregation accumulates', () => {
    expect(projectUsage({ ...base, aggregationMethod: null })).toEqual({ kind: 'none', reason: 'not-additive' });
  });
  it.each([
    [{ limit: -1 }, 'unlimited'],
    [{ windowStart: null, windowEnd: null }, 'lifetime'],
    [{ windowEnd: null }, 'lifetime'],
    [{ now: Date.parse('2026-11-01T23:00:00Z') }, 'too-early'],
    [{ used: 0 }, 'unused'],
    [{ now: Date.parse('2026-12-01T00:00:00Z') }, 'window-ended'],
    [{ now: Date.parse('2026-12-02T00:00:00Z') }, 'window-ended'],
    [{ windowStart: 'invalid' }, 'invalid-window'],
  ] as const)('does not project %j', (overrides, reason) => {
    expect(projectUsage({ ...base, ...overrides })).toEqual({ kind: 'none', reason });
  });
  it.each([1, 24])('never projects a %s-hour window', (hours) => {
    const start = Date.parse(base.windowStart!);
    expect(projectUsage({ ...base, windowEnd: new Date(start + hours * 3600000).toISOString(), now: start + hours * 1800000 })).toEqual({ kind: 'none', reason: 'too-early' });
  });
  it('uses non-calendar bounds, including their hour', () => {
    expect(projectUsage({ ...base, windowStart: '2026-11-03T16:00:00Z', windowEnd: '2026-11-24T16:00:00Z', now: Date.parse('2026-11-13T16:00:00Z') })).toMatchObject({ perDay: 60, grant: { kind: 'ON', at: '2026-11-20T08:00:00.000Z', daysBeforeReset: 4 } });
  });
});

describe('getUsageOutlook', () => {
  it.each([[1000, 0], [1030, 30]])('states the wall as a fact at %s', (used, overBy) => {
    expect(getUsageOutlook({ ...base, used })).toEqual({ kind: 'reached', target: 'grant', overBy });
  });
  it.each([[125, 0], [140, 15]])('names the tolerated ceiling at %s used against 100 granted', (used, overBy) => {
    expect(getUsageOutlook({ ...base, limit: 100, limitCapExceededOveragePercent: 25, used })).toEqual({ kind: 'reached', target: 'ceiling', overBy });
  });
  it('keeps the grant and its next ceiling distinct exactly at a soft grant', () => {
    expect(getUsageOutlook({ ...base, limit: 100, used: 100, limitCapExceededOveragePercent: 25 })).toMatchObject({ target: 'grant', crossing: { kind: 'REACHED' }, ceilingAfterGrant: { kind: 'ON' } });
  });
  it('aims at the ceiling inside tolerance', () => {
    expect(getUsageOutlook({ ...base, used: 1050, limitCapExceededOveragePercent: 10 })).toMatchObject({ kind: 'pace', target: 'ceiling', crossing: { kind: 'ON' }, ceilingAfterGrant: null });
  });
  it('keeps the next ceiling when exactly on a soft grant', () => {
    expect(getUsageOutlook({ ...base, used: 1000, limitCapExceededOveragePercent: 10 })).toMatchObject({ target: 'grant', crossing: { kind: 'REACHED' }, ceilingAfterGrant: { kind: 'ON' } });
  });
  it('names the ceiling after a grant reached before reset', () => {
    expect(getUsageOutlook({ ...base, limitCapExceededOveragePercent: 10 })).toMatchObject({ kind: 'pace', target: 'grant', ceilingAfterGrant: { kind: 'ON' } });
  });
  it('does not name a ceiling after a grant that holds until reset', () => {
    expect(getUsageOutlook({ ...base, used: 100, limitCapExceededOveragePercent: 10 })).toMatchObject({ crossing: { kind: 'AFTER_RESET' }, ceilingAfterGrant: null });
  });
  it('never draws a fact from an ended window', () => {
    expect(getUsageOutlook({ ...base, used: 1200, now: Date.parse('2026-12-02T00:00:00Z') })).toEqual({ kind: 'none', reason: 'window-ended' });
  });
  it('states a lifetime wall as a fact, without projecting a date', () => {
    expect(getUsageOutlook({ ...base, used: 1000, windowStart: null, windowEnd: null })).toEqual({ kind: 'reached', target: 'grant', overBy: 0 });
  });
  it('explains a lifetime counter instead of dating it', () => {
    expect(getUsageOutlook({ ...base, windowStart: null })).toEqual({ kind: 'none', reason: 'lifetime' });
  });
  it('has no outlook for unlimited counters', () => {
    expect(getUsageOutlook({ ...base, limit: -1 })).toEqual({ kind: 'none', reason: 'unlimited' });
  });
});

describe('warningBoundary', () => {
  it('uses the grant, not the ceiling', () => expect(warningBoundary(1000, 80)).toBe(800));
  it.each([0, null, undefined])('disables a %s percent warning', (percent) => expect(warningBoundary(1000, percent)).toBeNull());
  it.each([-1, null, undefined])('has no warning without a finite grant %s', (limit) => expect(warningBoundary(limit, 80)).toBeNull());
  it('supports a grant of zero without dividing by zero', () => expect(warningBoundary(0, 80)).toBe(0));
});
