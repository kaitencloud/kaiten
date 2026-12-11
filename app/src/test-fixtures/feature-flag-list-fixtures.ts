import type { FeatureFlag } from '@/api-client';
import type { FeatureFlagAppModelSeed } from '../../e2e/app/_support/model/feature-flag-app-model';
import {
  buildDashboardSummary,
  firstDay,
} from '../../e2e/app/_support/model/dashboard-summary';
import { buildVoucher } from '../../e2e/app/_support/fixtures/build-voucher';

export const FLAG_LIST_NOW = new Date('2026-12-11T10:00:00Z');
const date = (days: number) =>
  new Date(FLAG_LIST_NOW.getTime() + days * 86400000).toISOString();
const variants = [
  { name: 'off', value: false, description: 'Existing experience' },
  { name: 'on', value: true, description: 'New experience' },
];
const makeFlag = (
  slug: string,
  name: string,
  changes: Partial<FeatureFlag> = {},
) => ({
  id: `flag-${slug}`,
  slug,
  name,
  description: 'Controls access to the feature',
  type: 'boolean' as const,
  enabled: true,
  default_variant: { type: 'basic' as const, value: 'off' },
  variants,
  targetings: [
    {
      type: 'basic' as const,
      name: 'Eligible customers',
      rule: 'true',
      variant: 'on',
    },
  ],
  metadata: { owner: 'Product' },
  event_name: '',
  createdAt: date(-100),
  updatedAt: date(-10),
  createdBy: { id: 'contributor', name: 'Contributor' },
  updatedBy: { id: 'contributor', name: 'Contributor' },
  ...changes,
});
const ramp = (start: number, end: number) => ({
  name: 'Enterprise rollout',
  rule: "__kaiten.license.familySlug == 'enterprise'",
  type: 'rollout_date' as const,
  start: { variant: 'off', percentage: 0, date: date(start) },
  end: { variant: 'on', percentage: 60, date: date(end) },
});

/** Complete, fixed-date catalogue for period and optional-reading regressions. */
export function createFeatureFlagAttentionSeed(
  billingEnabled = true,
): FeatureFlagAppModelSeed {
  const featureFlags = [
    makeFlag('quiet-access', 'Quiet Access'),
    makeFlag('historical-access', 'Historical Access'),
    makeFlag('signed-webhooks', 'Signed Webhooks', {
      targetings: [ramp(-10, 10)],
    }),
    makeFlag('audit-format-v2', 'Audit Format v2', {
      targetings: [ramp(-40, -2)],
    }),
    makeFlag('sandbox-access', 'Sandbox Access', {
      targetings: [ramp(10, 30)],
    }),
    makeFlag('default-split', 'Default Split', {
      targetings: [],
      default_variant: {
        type: 'rollout_percentage',
        distribution: { off: 1, on: 3 },
      },
    }),
    makeFlag('unused-variant', 'Unused Variant', {
      variants: [
        ...variants,
        { name: 'preview', value: true, description: 'Not served' },
      ],
    }),
    makeFlag('license-version', 'License Version Access', {
      targetings: [
        {
          name: 'Enterprise v2',
          rule: "__kaiten.license.slug == 'enterprise-v2'",
          type: 'basic',
          variant: 'on',
        },
      ],
    }),
    makeFlag('voucher-access', 'Voucher Access', {
      targetings: [],
      variants: [
        variants[0],
        { name: 'advanced', value: true, description: 'Voucher grant' },
      ],
    }),
    makeFlag('disabled-flag', 'Disabled Flag', { enabled: false }),
  ];
  const vouchers = [
    buildVoucher({
      id: 'voucher-access',
      name: 'Advanced access boost',
      code: 'ADVANCED-ACCESS',
      voucherType: 'FLAG_GRANT',
      flagGrants: [{ flagSlug: 'voucher-access', variant: 'advanced' }],
      status: 'ACTIVE',
      startsAt: date(-20),
      expiresAt: date(30),
      duration: 'FOREVER',
    }),
  ];
  const summary = (range: '7d' | '30d' | '90d') => {
    const result = buildDashboardSummary({ now: FLAG_LIST_NOW, range });
    const days = Math.min(result.range.days, 60);
    result.range.auditTrailDays = days;
    result.range.auditTrailFrom = firstDay(FLAG_LIST_NOW, days);
    const perFlag = featureFlags.map((flag) => ({
      slug: flag.slug!,
      name: flag.name,
      enabled: flag.enabled,
      evaluations:
        !flag.enabled || flag.slug === 'quiet-access'
          ? 0
          : flag.slug === 'historical-access'
            ? range === '90d'
              ? 214
              : 0
            : flag.slug === 'signed-webhooks'
              ? 1000
              : 100,
    }));
    result.featureFlags = {
      total: featureFlags.length,
      enabled: featureFlags.filter((flag) => flag.enabled).length,
      notEvaluated: perFlag.filter(
        (flag) => flag.enabled && flag.evaluations === 0,
      ).length,
      evaluations: perFlag.reduce((total, flag) => total + flag.evaluations, 0),
      perFlag,
    };
    return result;
  };
  return {
    featureFlags,
    listReadings: {
      summaries: {
        '7d': summary('7d'),
        '30d': summary('30d'),
        '90d': summary('90d'),
      },
      vouchers,
      billingEnabled,
    },
  };
}
