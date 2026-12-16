import { describe, expect, it } from 'vite-plus/test';
import type { RateCardLicense } from '@/domains/ai-credits';
import { ruleCountsByModel, vendorCostSummary } from '../model-list-model';

describe('vendorCostSummary', () => {
  it('shows token costs per million tokens, by an exact shift of the decimal', () => {
    expect(
      vendorCostSummary({ currency: 'USD', perInputToken: '0.000003', perOutputToken: '0.000015' }),
    ).toEqual({ input: '3', output: '15', unit: null });
    expect(vendorCostSummary({ currency: 'USD', perInputToken: '0.00000002' })).toEqual({
      input: '0.02',
      output: null,
      unit: null,
    });
    expect(vendorCostSummary({ currency: 'USD', perInputToken: '0.000000125' })?.input).toBe('0.125');
  });

  it('shows a unit cost as it is', () => {
    expect(vendorCostSummary({ currency: 'USD', perUnit: '0.04' })).toEqual({ input: null, output: null, unit: '0.04' });
  });

  it('is null for a model with no cost', () => {
    expect(vendorCostSummary(undefined)).toBeNull();
    expect(vendorCostSummary({ currency: 'USD' })).toBeNull();
  });
});

describe('ruleCountsByModel', () => {
  const rule = (modelSlug: string | null, status = 'ACTIVE') => ({ modelSlug, status });
  const licenses = [
    { conversionRules: [rule('gpt-5'), rule(null), rule('sonnet')] },
    { conversionRules: [rule('gpt-5'), rule('opus', 'ARCHIVED')] },
  ] as unknown as RateCardLicense[];

  it('counts the active rules that name a model, over every version, and no wildcard', () => {
    const counts = ruleCountsByModel(licenses);

    expect(counts.get('gpt-5')).toBe(2);
    expect(counts.get('sonnet')).toBe(1);
    expect(counts.has('opus')).toBe(false);
    expect(counts.size).toBe(2);
  });
});
