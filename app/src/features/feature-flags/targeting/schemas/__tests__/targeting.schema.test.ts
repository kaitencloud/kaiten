import { describe, expect, it } from 'vite-plus/test';
import {
  basicTargetingFormSchema,
  rolloutDateTargetingFormSchema,
  rolloutPercentageTargetingFormSchema,
  validateDistribution,
} from '../targeting.schema';

const ERRORS = 'Features.Targeting.Errors';

function messagesOf(result: {
  success: boolean;
  error?: { issues: Array<{ message: string }> };
}) {
  return result.success ? [] : result.error!.issues.map((i) => i.message);
}

describe('basicTargetingFormSchema', () => {
  const valid = {
    type: 'basic',
    name: 'Beta customers',
    rule: 'customer.slug == "acme"',
    variant: 'on',
  };

  it('accepts a named rule with a variant', () => {
    expect(basicTargetingFormSchema.safeParse(valid).success).toBe(true);
  });

  it.each([
    ['name', `${ERRORS}.nameRequired`],
    ['rule', `${ERRORS}.ruleRequired`],
    ['variant', `${ERRORS}.variantRequired`],
  ])('asks for a %s when it is empty', (field, message) => {
    const result = basicTargetingFormSchema.safeParse({
      ...valid,
      [field]: '',
    });

    expect(messagesOf(result)).toEqual([message]);
  });
});

describe('rolloutPercentageTargetingFormSchema', () => {
  const rolloutOf = (distribution: Record<string, number>) =>
    rolloutPercentageTargetingFormSchema.safeParse({
      type: 'rollout_percentage',
      name: 'Gradual',
      rule: 'true',
      distribution,
    });

  it('accepts a distribution that adds up to 100', () => {
    expect(rolloutOf({ on: 30, off: 70 }).success).toBe(true);
    expect(rolloutOf({ on: 100 }).success).toBe(true);
  });

  // Not pinned at exactly 0.01 away: whether 99.99 or 100.01 passes depends on
  // how the addition rounds ({ on: 50, off: 49.99 } passes, { on: 99.99 } does
  // not), so the tests stay on either side of the tolerance.
  it('refuses a distribution two hundredths away from 100, either way', () => {
    expect(messagesOf(rolloutOf({ on: 50, off: 49.98 }))).toEqual([
      `${ERRORS}.distributionSum`,
    ]);
    expect(messagesOf(rolloutOf({ on: 50, off: 50.02 }))).toEqual([
      `${ERRORS}.distributionSum`,
    ]);
  });

  it('forgives what floating point adds to a sum that is 100', () => {
    // 0.1 + 0.2 + 99.7 is not exactly 100 in binary floating point.
    expect(rolloutOf({ a: 0.1, b: 0.2, c: 99.7 }).success).toBe(true);
    expect(rolloutOf({ on: 50, off: 49.995 }).success).toBe(true);
    expect(rolloutOf({ on: 50, off: 50.005 }).success).toBe(true);
  });

  it('refuses an empty distribution, which adds up to 0', () => {
    expect(rolloutOf({}).success).toBe(false);
  });

  it('refuses a percentage under 0 or over 100 for a variant', () => {
    expect(rolloutOf({ on: -10, off: 110 }).success).toBe(false);
    expect(rolloutOf({ on: 101 }).success).toBe(false);
  });

  it('keeps the path of the refusal on the distribution field', () => {
    const result = rolloutOf({ on: 10 });

    expect(result.success).toBe(false);
    expect(result.error!.issues[0].path).toEqual(['distribution']);
  });
});

describe('validateDistribution', () => {
  it.each([
    [{ on: 100 }, true],
    [{ on: 99.98 }, false],
    [{ on: 100.02 }, false],
    [{ on: 99.995 }, true],
    [{ on: 100.005 }, true],
    [{ on: 0, off: 0 }, false],
    [{}, false],
  ])('%j gives %s', (distribution, expected) => {
    expect(validateDistribution(distribution)).toBe(expected);
  });
});

describe('rolloutDateTargetingFormSchema', () => {
  const dateRolloutWith = (start: unknown, end: unknown = undefined) =>
    rolloutDateTargetingFormSchema.safeParse({
      type: 'rollout_date',
      name: 'Ramp',
      rule: 'true',
      start: { date: '2026-01-01', variant: 'off', percentage: 0, ...(start as object) },
      end: { date: '2026-02-01', variant: 'on', percentage: 100, ...(end as object) },
    });

  it('accepts a ramp from 0 to 100', () => {
    expect(dateRolloutWith({}).success).toBe(true);
  });

  it('accepts the bounds, and a percentage typed as text', () => {
    expect(dateRolloutWith({ percentage: 0 }, { percentage: 100 }).success).toBe(
      true,
    );
    const result = dateRolloutWith({ percentage: '25' }, { percentage: '75.5' });

    expect(result.success).toBe(true);
    expect(result.data!.start.percentage).toBe(25);
    expect(result.data!.end.percentage).toBe(75.5);
  });

  describe.each(['start', 'end'] as const)('the %s percentage', (side) => {
    const withPercentage = (percentage: unknown) =>
      side === 'start'
        ? dateRolloutWith({ percentage })
        : dateRolloutWith({}, { percentage });

    it.each([
      ['empty', '', `${ERRORS}.percentageRequired`],
      ['abc', 'abc', `${ERRORS}.percentageInvalid`],
      ['-1', -1, `${ERRORS}.percentageMin`],
      ['101', 101, `${ERRORS}.percentageMax`],
      ['-1 as text', '-1', `${ERRORS}.percentageMin`],
      ['101 as text', '101', `${ERRORS}.percentageMax`],
    ])('refuses %s with its own message', (_label, percentage, message) => {
      const result = withPercentage(percentage);

      expect(messagesOf(result)).toEqual([message]);
      expect(result.error!.issues[0].path).toEqual([side, 'percentage']);
    });
  });

  it('asks for both dates and both variants', () => {
    const result = dateRolloutWith(
      { date: '', variant: '' },
      { date: '', variant: '' },
    );

    expect(messagesOf(result)).toEqual(
      expect.arrayContaining([
        `${ERRORS}.startDateRequired`,
        `${ERRORS}.startVariantRequired`,
        `${ERRORS}.endDateRequired`,
        `${ERRORS}.endVariantRequired`,
      ]),
    );
  });
});
