import type { FeatureFlag, RolloutDateTargeting } from '@/api-client';

export const NOW = new Date('2026-11-20T09:00:00.000Z');
const date = (days: number) =>
  new Date(NOW.getTime() + days * 86_400_000).toISOString();
export function ramp(
  start = -10,
  end = 10,
  from = 0,
  to = 100,
): RolloutDateTargeting {
  return {
    type: 'rollout_date',
    name: 'Release',
    rule: 'true',
    start: { variant: 'standard', percentage: from, date: date(start) },
    end: { variant: 'premium', percentage: to, date: date(end) },
  };
}
export function flag(
  slug: string,
  targetings: FeatureFlag['targetings'] = [ramp()],
  overrides: Partial<FeatureFlag> = {},
): FeatureFlag {
  return {
    id: slug,
    slug,
    name: slug,
    description: null,
    enabled: true,
    type: 'string',
    metadata: {},
    event_name: '',
    variants: [
      { name: 'standard', value: 'standard', description: '' },
      { name: 'premium', value: 'premium', description: '' },
    ],
    default_variant: { type: 'basic', value: 'standard' },
    targetings,
    ...overrides,
  };
}
export const FLAGS = [
  flag('half'),
  flag('long', [ramp(-20, 17)]),
  flag('scheduled', [ramp(11, 31)]),
  flag('complete', [ramp(-52, -32)]),
  flag('second', [
    {
      type: 'basic',
      name: 'Pilot',
      rule: 'context.pilot == true',
      variant: 'premium',
    },
    ramp(),
  ]),
  flag('partial', [ramp(-10, 10, 0, 60)]),
  flag('disabled', [ramp()], { enabled: false }),
  flag('default', null, { default_variant: ramp() }),
  flag('fixed', [
    {
      type: 'rollout_percentage',
      name: 'Experiment',
      rule: 'true',
      distribution: { standard: 1, premium: 3 },
    },
  ]),
];
