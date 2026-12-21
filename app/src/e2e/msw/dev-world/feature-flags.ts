import type { FeatureFlag } from '@/api-client';
import { TEST_USER } from '../../../../e2e/app/_support/fixtures';
import type { FeatureFlagAppModelSeed } from '../../../../e2e/app/_support/model/feature-flag-app-model';
import { daysAgo, daysFromNow, minutesAgo } from './dates';

export type FeatureFlagRecord = NonNullable<
  FeatureFlagAppModelSeed['featureFlags']
>[number];

const buildFeatureFlag = ({
  createdAt,
  updatedAt = createdAt,
  ...flag
}: Omit<FeatureFlag, 'id'> & {
  createdAt: string;
  slug: string;
  updatedAt?: string;
}): FeatureFlagRecord => ({
  ...flag,
  createdAt,
  createdBy: TEST_USER,
  id: `feature-flag-${flag.slug}`,
  updatedAt,
  updatedBy: TEST_USER,
});

const onOff = [
  { description: 'Turned off', name: 'off', value: false },
  { description: 'Turned on', name: 'on', value: true },
];

/** New checkout was last changed minutes ago: the audit trail records it. */
export const createFeatureFlags = (): FeatureFlagRecord[] => [
  buildFeatureFlag({
    createdAt: daysAgo(90),
    default_variant: { type: 'basic', value: 'control' },
    description: 'Opens the revamped dashboard to beta testers',
    enabled: true,
    event_name: 'beta_access_evaluated',
    metadata: { owner: 'Growth Team' },
    name: 'Beta Access',
    slug: 'beta-access',
    targetings: [
      {
        name: 'Enterprise customers',
        rule: 'context.license == "enterprise"',
        type: 'basic',
        variant: 'beta',
      },
    ],
    type: 'string',
    updatedAt: daysAgo(10),
    variants: [
      { description: 'Existing experience', name: 'control', value: 'control' },
      { description: 'Beta experience', name: 'beta', value: 'beta' },
    ],
  }),
  buildFeatureFlag({
    createdAt: daysAgo(60),
    default_variant: { type: 'basic', value: 'off' },
    description: 'Gradually introduces a redesigned homepage',
    enabled: false,
    event_name: 'homepage_redesign_evaluated',
    metadata: { owner: 'Platform Team' },
    name: 'Homepage Redesign',
    slug: 'homepage-redesign',
    targetings: [
      {
        distribution: { off: 50, on: 50 },
        name: 'EU experiment',
        rule: 'context.region == "eu"',
        type: 'rollout_percentage',
      },
    ],
    type: 'boolean',
    variants: onOff,
  }),
  buildFeatureFlag({
    createdAt: daysAgo(30),
    default_variant: { type: 'basic', value: 'off' },
    description: 'Routes shoppers to the new checkout',
    enabled: true,
    event_name: 'new_checkout_evaluated',
    metadata: {},
    name: 'New Checkout',
    slug: 'new-checkout',
    targetings: [
      {
        name: 'Globex pilot',
        rule: 'context.customer == "globex"',
        type: 'basic',
        variant: 'on',
      },
    ],
    type: 'boolean',
    updatedAt: minutesAgo(25),
    variants: onOff,
  }),
  ...createCalendarFeatureFlags(),
  ...createAttentionFlags(),
];

function createCalendarFeatureFlags(): FeatureFlagRecord[] {
  const now = Date.now();
  const date = (days: number) =>
    new Date(now + days * 86_400_000).toISOString();
  const ramp = (start = -10, end = 10, endPercentage = 100) => ({
    type: 'rollout_date' as const,
    name: 'Release',
    rule: 'true',
    start: { variant: 'standard', percentage: 0, date: date(start) },
    end: { variant: 'premium', percentage: endPercentage, date: date(end) },
  });
  const configurations = [
    {
      slug: 'webhooks-release',
      name: 'Webhooks Release',
      targetings: [ramp()],
    },
    {
      slug: 'sandbox-release',
      name: 'Sandbox Release',
      targetings: [ramp(11, 31)],
    },
    {
      slug: 'audit-format',
      name: 'Audit Format',
      targetings: [ramp(-52, -32)],
    },
    {
      slug: 'scim-provisioning',
      name: 'SCIM Provisioning',
      targetings: [
        {
          type: 'basic' as const,
          name: 'Pilot',
          rule: 'context.pilot == true',
          variant: 'premium',
        },
        ramp(-20, 17),
      ],
    },
    {
      slug: 'export-release',
      name: 'Export Release',
      targetings: [ramp(-10, 10, 60)],
    },
    {
      slug: 'paused-release',
      name: 'Paused Release',
      targetings: [ramp()],
      enabled: false,
    },
    {
      slug: 'default-release',
      name: 'Default Release',
      targetings: null,
      default_variant: ramp(),
    },
    {
      slug: 'dashboard-split',
      name: 'Dashboard Split',
      targetings: [
        {
          type: 'rollout_percentage' as const,
          name: 'Experiment',
          rule: 'true',
          distribution: { standard: 1, premium: 3 },
        },
      ],
    },
  ];
  return configurations.map((config) =>
    buildFeatureFlag({
      createdAt: date(-90),
      default_variant: { type: 'basic', value: 'standard' },
      description: 'Controls a staged release',
      enabled: true,
      event_name: '',
      metadata: {},
      type: 'string',
      variants: [
        {
          description: 'Existing experience',
          name: 'standard',
          value: 'standard',
        },
        { description: 'New experience', name: 'premium', value: 'premium' },
      ],
      ...config,
    }),
  );
}

/** Distinct configuration signals, dated relative to the world clock. */
function createAttentionFlags(): FeatureFlagRecord[] {
  const make = (
    slug: string,
    name: string,
    changes: Partial<FeatureFlag> = {},
  ) =>
    buildFeatureFlag({
      createdAt: daysAgo(100),
      default_variant: { type: 'basic', value: 'off' },
      description: 'Controls access to the feature',
      enabled: true,
      event_name: '',
      metadata: {},
      name,
      slug,
      targetings: [
        {
          name: 'Eligible customers',
          rule: 'true',
          type: 'basic',
          variant: 'on',
        },
      ],
      type: 'boolean',
      variants: onOff,
      ...changes,
    });
  const ramp = (name: string, start: string, end: string) => ({
    name,
    rule: "__kaiten.license.familySlug == 'enterprise'",
    type: 'rollout_date' as const,
    start: { variant: 'off', percentage: 0, date: start },
    end: { variant: 'on', percentage: 60, date: end },
  });
  return [
    make('signed-webhooks', 'Signed Webhooks', {
      targetings: [ramp('Enterprise rollout', daysAgo(10), daysFromNow(10))],
    }),
    make('audit-format-v2', 'Audit Format v2', {
      targetings: [ramp('New audit format', daysAgo(40), daysAgo(2))],
    }),
    make('sandbox-access', 'Sandbox Access', {
      targetings: [
        ramp('Production opening', daysFromNow(10), daysFromNow(30)),
      ],
    }),
    make('default-split', 'Default Split', {
      targetings: [],
      default_variant: {
        type: 'rollout_percentage',
        distribution: { off: 1, on: 3 },
      },
    }),
    make('unused-variant', 'Unused Variant', {
      variants: [
        ...onOff,
        {
          name: 'preview',
          value: true,
          description: 'Not served by configuration',
        },
      ],
    }),
    make('quiet-access', 'Quiet Access'),
    make('license-version', 'License Version Access', {
      targetings: [
        {
          name: 'Enterprise v2',
          type: 'basic',
          variant: 'on',
          rule: "__kaiten.license.slug == 'enterprise-v2'",
        },
      ],
    }),
    make('voucher-access', 'Voucher Access', {
      targetings: [],
      variants: [
        ...onOff,
        { name: 'advanced', value: true, description: 'Granted by a voucher' },
      ],
    }),
    make('rate-limit', 'Rate Limit', { targetings: [], variants: [onOff[0]] }),
  ];
}
