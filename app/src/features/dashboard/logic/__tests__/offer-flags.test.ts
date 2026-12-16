import { describe, expect, it } from 'vite-plus/test';
import type { FeatureFlag, RolloutDateTargeting } from '@/api-client';
import { flagsToReview, liveRollouts } from '../offer-flags';

const now = new Date('2026-10-07T12:00:00Z');
const at = (days: number) =>
  new Date(now.getTime() + days * 86_400_000).toISOString();

const ramp = (start: number, end: number): RolloutDateTargeting => ({
  end: { date: at(end), percentage: 100, variant: 'on' },
  name: 'Release',
  rule: 'true',
  start: { date: at(start), percentage: 0, variant: 'off' },
  type: 'rollout_date',
});

const flag = (
  slug: string,
  overrides: Partial<FeatureFlag> = {},
): FeatureFlag => ({
  default_variant: { type: 'basic', value: 'off' },
  description: null,
  enabled: true,
  event_name: '',
  id: slug,
  metadata: {},
  name: slug,
  slug,
  targetings: [ramp(-5, 5)],
  type: 'string',
  variants: [
    { description: '', name: 'off', value: 'off' },
    { description: '', name: 'on', value: 'on' },
  ],
  ...overrides,
});

describe('the flags to review', () => {
  const flags = [
    flag('running'),
    flag('finished', { targetings: [ramp(-9, -3)] }),
    flag('idle'),
    flag('no-rule', { targetings: [] }),
  ];
  const review = (
    evaluationOf?: Parameters<typeof flagsToReview>[1]['evaluationOf'],
    vouchers: Parameters<typeof flagsToReview>[1]['vouchers'] = [],
  ) =>
    flagsToReview(flags, {
      evaluationOf,
      locale: 'en',
      now,
      vouchers,
    }).map((reading) => [reading.flag.slug, reading.signals]);

  it('keeps what leaves something to do, the most pressing first, and drops the rest', () => {
    expect(
      review((slug) => ({
        count: slug === 'idle' ? 0 : 5,
        ratio: 1,
        since: at(-30),
      })),
    ).toEqual([
      ['idle', ['never-evaluated']],
      ['finished', ['rollout-complete']],
      ['no-rule', ['unused-variant']],
    ]);
  });

  it('does not take a missing count for a zero', () => {
    expect(review().map(([slug]) => slug)).toEqual(['finished', 'no-rule']);
  });

  it('does not call a variant unused when a voucher it could not read may serve it', () => {
    expect(review(undefined, null).map(([slug]) => slug)).toEqual(['finished']);
  });
});

describe('the live rollouts', () => {
  it('lists the ones under way, then to come, as far as the flag applies them', () => {
    const rollouts = liveRollouts(
      [
        flag('to-come', { targetings: [ramp(4, 9)] }),
        flag('finished', { targetings: [ramp(-9, -3)] }),
        flag('running'),
        flag('off', { enabled: false }),
        // Off, a flag still serves its default.
        flag('off-default', {
          default_variant: ramp(-1, 8),
          enabled: false,
          targetings: [],
        }),
      ],
      now,
    );

    expect(rollouts.map((row) => row.flag.slug)).toEqual([
      'running',
      'off-default',
      'to-come',
    ]);
  });
});
