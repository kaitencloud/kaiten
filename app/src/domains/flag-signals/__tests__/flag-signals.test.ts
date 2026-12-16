import { describe, expect, it } from 'vite-plus/test';
import type { FeatureFlag, Voucher } from '@/api-client';
import { attentionRank, compareAttention, countSignal, flagSignals, readFlag, SIGNAL_PREDICATES, unusedVariants, type SignalContext, type SignalKind } from '../logic/flag-signals';
const now = new Date('2026-11-20T09:00:00Z');
const flag: FeatureFlag = { id: 'f', name: 'Flag', slug: 'flag', type: 'string', enabled: true, description: null, event_name: '', metadata: {}, variants: [{ name: 'old', description: '', value: 'old' }, { name: 'new', description: '', value: 'new' }], default_variant: { type: 'basic', value: 'old' }, targetings: [{ name: 'Rule', rule: 'true', type: 'basic', variant: 'new' }] };
const context: SignalContext = { flag, now, vouchers: [] };
const ramp = { type: 'rollout_date' as const, name: 'Ramp', rule: 'true', start: { variant: 'old', percentage: 0, date: '2026-11-10T09:00:00Z' }, end: { variant: 'new', percentage: 60, date: '2026-11-30T09:00:00Z' } };
const voucher = { id: 'v', name: 'Boost', status: 'ACTIVE', flagGrants: [{ flagSlug: 'flag', variant: 'new' }] } as Voucher;
const cases: [SignalKind, Partial<SignalContext>][] = [
  ['never-evaluated', { evaluation: { count: 0, since: '2026-11-01T00:00:00Z', ratio: 0 } }],
  ['rollout-complete', { flag: { ...flag, targetings: [ramp] }, now: new Date('2026-12-01T00:00:00Z') }],
  ['rollout-running', { flag: { ...flag, targetings: [ramp] } }],
  ['rollout-scheduled', { flag: { ...flag, targetings: [ramp] }, now: new Date('2026-11-01T00:00:00Z') }],
  ['names-license-version', { flag: { ...flag, targetings: [{ ...flag.targetings![0], rule: "__kaiten.license.slug == 'premium-v3'" }] } }],
  ['unused-variant', { flag: { ...flag, variants: [...flag.variants!, { name: 'unused', description: '', value: 'unused' }] } }],
  ['disabled', { flag: { ...flag, enabled: false } }],
  ['no-rule', { flag: { ...flag, targetings: [], variants: [flag.variants![0]] } }],
  ['voucher-grant', { vouchers: [voucher] }],
];
describe('flag signals', () => {
  it.each([ramp.start.date, ramp.end.date])('is running at the inclusive dated edge %s', (instant) => {
    expect(flagSignals({ ...context, now: new Date(instant), flag: { ...flag, targetings: [ramp] } })).toEqual(['rollout-running']);
  });
  it('a voucher cannot serve an otherwise unused variant on a disabled flag', () => {
    const active = { ...context, flag: { ...flag, targetings: [] }, vouchers: [voucher] };
    expect(unusedVariants(active)).toEqual([]);
    const disabled = { ...active, flag: { ...active.flag, enabled: false } };
    expect(unusedVariants(disabled).map((variant) => variant.name)).toEqual(['new']);
    expect(flagSignals(disabled)).toEqual(['unused-variant', 'disabled', 'no-rule']);
  });
  it('has no signal for a used, enabled flag whose count is unknown', () => expect(flagSignals(context)).toEqual([]));
  it.each(cases)('reads %s alone', (kind, changes) => expect(flagSignals({ ...context, ...changes })).toEqual([kind]));
  it.each(cases)('retains only configuration signals on a disabled flag with %s', (kind, changes) => {
    const modified = { ...context, ...changes };
    const signals = flagSignals({ ...modified, flag: { ...modified.flag, enabled: false } });
    expect(signals).toContain('disabled');
    expect(signals.every((signal) => ['disabled', 'no-rule', 'unused-variant', 'names-license-version'].includes(signal))).toBe(true);
    if (['no-rule', 'unused-variant', 'names-license-version'].includes(kind)) expect(signals).toContain(kind);
  });
  it('never substitutes an absent count with zero or signals a disabled zero', () => {
    expect(flagSignals(context)).not.toContain('never-evaluated');
    expect(flagSignals({ ...context, flag: { ...flag, enabled: false }, evaluation: { count: 0, ratio: 0, since: '' } })).not.toContain('never-evaluated');
  });
  it('reads license version text, not familySlug, including quoted text', () => {
    const text = (rule: string) => flagSignals({ ...context, flag: { ...flag, targetings: [{ ...flag.targetings![0], rule }] } });
    expect(text("__kaiten.license.familySlug == 'premium'")).not.toContain('names-license-version');
    expect(text("'__kaiten.license.slug'")).toContain('names-license-version');
  });
  it('counts a known active voucher variant as used, but not other flags, statuses or removed variants', () => {
    const noRule = { ...context, flag: { ...flag, targetings: [] } };
    expect(unusedVariants(noRule).map((v) => v.name)).toEqual(['new']);
    expect(unusedVariants({ ...noRule, vouchers: [voucher] })).toEqual([]);
    for (const status of ['DRAFT', 'EXPIRED', 'ARCHIVED'] as const) expect(unusedVariants({ ...noRule, vouchers: [{ ...voucher, status }] })).toHaveLength(1);
    expect(flagSignals({ ...context, vouchers: [{ ...voucher, flagGrants: [{ flagSlug: 'other', variant: 'new' }] }] })).not.toContain('voucher-grant');
    expect(flagSignals({ ...context, vouchers: [{ ...voucher, flagGrants: [{ flagSlug: 'flag', variant: 'removed' }] }] })).not.toContain('voucher-grant');
  });
  it('treats default splits and both dated endpoints as serving, with zero weights unused', () => {
    expect(unusedVariants({ ...context, flag: { ...flag, targetings: [], default_variant: { type: 'rollout_date', start: ramp.start, end: ramp.end } } })).toEqual([]);
    expect(unusedVariants({ ...context, flag: { ...flag, targetings: [], default_variant: { type: 'rollout_percentage', distribution: { old: 3, new: 0 } } } }).map((v) => v.name)).toEqual(['new']);
  });
});
describe('attention and counts', () => {
  it.each([
    ['rollout-running', '2026-11-20T09:00:00Z', 40.01, 'rollout'],
    ['rollout-complete', '2026-12-01T09:00:00Z', 80.01, 'cleanup'],
    ['rollout-scheduled', '2026-11-01T09:00:00Z', 30.01, undefined],
  ] as const)('counts each rule for %s in the rank, but the flag only once', (kind, instant, rank, filter) => {
    const row = readFlag({ ...context, now: new Date(instant), flag: { ...flag, targetings: [ramp, { ...ramp, name: 'Second ramp' }] } });
    expect(row.signals).toEqual([kind, kind]);
    expect(row.attention).toBe(rank);
    if (filter) expect(countSignal([row], filter)).toBe(1);
  });
  it('ranks each license-version rule, including on a disabled flag', () => {
    const rules = ['First', 'Second'].map((name) => ({ type: 'basic' as const, name, rule: "__kaiten.license.slug == 'premium-v3'", variant: 'new' }));
    const row = readFlag({ ...context, flag: { ...flag, targetings: rules } });
    expect(row.attention).toBe(70.01);
    expect(row.reasons['names-license-version']).toEqual(['First', 'Second']);
    expect(readFlag({ ...context, flag: { ...flag, targetings: rules, enabled: false } }).attention).toBe(70.02);
  });
  it('ranks valid active voucher grants individually and excludes removed variants from reasons', () => {
    const row = readFlag({ ...context, vouchers: [voucher, { ...voucher, id: 'second', name: 'Second boost' }, { ...voucher, id: 'unknown', name: 'Unknown boost', flagGrants: [{ flagSlug: 'flag', variant: 'removed' }] }] });
    expect(row.signals).toEqual(['voucher-grant', 'voucher-grant']);
    expect(row.attention).toBe(20.01);
    expect(row.reasons['voucher-grant']).toEqual(['Boost', 'Second boost']);
    expect(countSignal([row], 'voucher')).toBe(1);
  });
  it('uses the heaviest weight, a hundredth for extra signals, zero for none', () => {
    expect(attentionRank([])).toBe(0);
    expect(attentionRank(['disabled', 'unused-variant', 'no-rule'])).toBe(60.02);
    expect(attentionRank(['never-evaluated'])).toBe(90);
  });
  it('breaks rank ties by name, and prioritises rank over name', () => {
    const a = readFlag({ ...context, flag: { ...flag, name: 'Alpha' } });
    const z = readFlag({ ...context, flag: { ...flag, name: 'Zulu' } });
    expect(compareAttention(a, z, 'en')).toBeLessThan(0);
    expect(compareAttention({ ...z, attention: 90 }, a, 'en')).toBeLessThan(0);
  });
  it.each([
    ['rollout', 1, ['rollout-running']],
    ['cleanup', 2, ['rollout-complete', 'unused-variant']],
    ['never-evaluated', 1, ['never-evaluated']],
    ['disabled', 1, ['disabled']],
    ['no-rule', 1, ['no-rule']],
    ['voucher', 1, ['voucher-grant']],
  ] as const)('counts and filters the literal catalogue for %s', (key, count, slugs) => {
    const rows = cases.map(([kind, changes]) => readFlag({
      ...context, ...changes,
      flag: { ...(changes.flag ?? flag), id: kind, slug: kind, name: kind },
      vouchers: (changes.vouchers ?? []).map((voucher) => ({ ...voucher, flagGrants: voucher.flagGrants.map((grant) => ({ ...grant, flagSlug: kind })) })),
    }));
    expect(countSignal(rows, key)).toBe(count);
    expect(rows.filter(SIGNAL_PREDICATES[key]).map((row) => row.flag.slug)).toEqual(slugs);
  });
  it('counts cleanup only once for a completed rollout and an unused variant together', () => {
    const row = readFlag({ ...context, now: new Date('2026-12-01Z'), flag: { ...flag, targetings: [ramp], variants: [...flag.variants!, { name: 'unused', value: 'unused', description: '' }] } });
    expect(row.signals).toEqual(['rollout-complete', 'unused-variant']);
    expect(countSignal([row], 'cleanup')).toBe(1);
  });
});
