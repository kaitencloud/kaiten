import {
  ADA,
  buildEntitlement,
  buildFeatureFlag,
  buildFeatureRecord,
  DELETED_RELEASE,
  type FeatureRecord,
  GRACE,
} from '../_support/fixtures';
import type {
  LinkableEntitlement,
  LinkableFlag,
} from '../_support/model/feature-catalog-app-model';
import { releaseOf } from './feature-catalog.world';

/**
 * The links of the Features of one product to its feature flags, its entitlements and its
 * Releases: the flags and the entitlements the organization has, the Features told with links, and
 * the Instances granted an entitlement. They are added to the Features of
 * `feature-catalog.world.ts` by the scenario that draws links, so that the Features the other
 * scenarios and specs rely on stay as they are. The Releases are those of that world.
 */

/**
 * The feature flags of the organization. Some are linked to a Feature (`LINKED_FEATURES` says which),
 * the others are free to be: `FREE_FLAGS`.
 */
export const LINKABLE_FLAGS: LinkableFlag[] = [
  {
    id: 'feature-flag-new-checkout-flow',
    name: 'New checkout flow',
    slug: 'new-checkout-flow',
    type: 'boolean',
  },
  {
    id: 'feature-flag-checkout-rollout',
    name: 'Checkout rollout',
    slug: 'checkout-rollout',
    type: 'string',
  },
  {
    id: 'feature-flag-checkout-experiment',
    name: 'Checkout experiment',
    slug: 'checkout-experiment',
    type: 'number',
  },
  {
    id: 'feature-flag-checkout-kill-switch',
    name: 'Checkout kill switch',
    slug: 'checkout-kill-switch',
    type: 'boolean',
  },
  {
    id: 'feature-flag-checkout-banner',
    name: 'Checkout banner',
    slug: 'checkout-banner',
    type: 'object',
  },
  {
    id: 'feature-flag-import-wizard',
    name: 'Import wizard',
    slug: 'import-wizard',
    type: 'boolean',
  },
  {
    id: 'feature-flag-import-beta',
    name: 'Import beta',
    slug: 'import-beta',
    type: 'string',
  },
  {
    id: 'feature-flag-dark-theme-toggle',
    name: 'Dark theme toggle',
    slug: 'dark-theme-toggle',
    type: 'boolean',
  },
  {
    id: 'feature-flag-csv-columns',
    name: 'CSV columns',
    slug: 'csv-columns',
    type: 'boolean',
  },
];

/**
 * The beta stage some of the flags name in their metadata, by slug: the three stages of the console
 * and one of the organization's own, shown as it is written. The other flags name none.
 */
export const FLAG_BETA_STAGES = {
  'checkout-banner': 'limited_preview',
  'checkout-experiment': 'private_beta',
  'checkout-rollout': 'public_beta',
  'import-beta': 'open_beta',
} as const satisfies Record<string, string>;

/** The flags no Feature is linked to, live: what a link to a Feature may be made to. */
export const FREE_FLAGS = [
  'csv-columns',
  'dark-theme-toggle',
  'import-wizard',
] as const;

/**
 * The entitlements of the organization: a boolean, a number, a configuration, an AI credit one
 * and a combined one, which a Feature cannot be linked to.
 */
export const LINKABLE_ENTITLEMENTS: LinkableEntitlement[] = [
  { id: 'entitlement-seats', name: 'Seats', slug: 'seats', type: 'NUMBER' },
  {
    id: 'entitlement-single-sign-on',
    name: 'Single sign-on',
    slug: 'single-sign-on',
    type: 'BOOLEAN',
  },
  {
    id: 'entitlement-audit-retention',
    name: 'Audit retention',
    slug: 'audit-retention',
    type: 'CONFIG',
  },
  {
    id: 'entitlement-import-rows',
    name: 'Import rows',
    slug: 'import-rows',
    type: 'NUMBER',
  },
  {
    id: 'entitlement-api-calls',
    name: 'API calls',
    slug: 'api-calls',
    type: 'NUMBER',
  },
  {
    id: 'entitlement-ai-credits',
    name: 'AI credits',
    slug: 'ai-credits',
    type: 'NUMBER_AI_CREDIT',
  },
  {
    id: 'entitlement-total-usage',
    name: 'Total usage',
    slug: 'total-usage',
    type: 'NUMBER',
    usageSource: 'COMBINED_USAGE',
  },
];

/** The Instances granted each entitlement, by its slug: what archiving `team-workspaces` warns of. */
export const GRANTED_INSTANCES = {
  seats: ['acme-production', 'globex-production', 'initech-staging'],
  'single-sign-on': ['acme-production'],
} as const satisfies Record<string, readonly string[]>;

/** What each Feature this world adds is there to show. */
export const LINKED_FEATURES = {
  /** BETA, linked to five flags: each of the four roles and none, one role changed since. */
  severalFlags: { name: 'New checkout', slug: 'new-checkout' },
  /**
   * GA, with one live flag and a link of each kind that ended: unlinked, and the flag deleted. Its
   * Releases too: v1.4.0 and v1.6.0 live (v1.6.0 was never deployed, so it can be deleted), v1.3.0
   * withdrawn and v1.2.0 deleted while named.
   */
  endedLinks: { name: 'Bulk import', slug: 'bulk-import' },
  /** GA, linked to three entitlements and no flag; three Instances are granted two of them. */
  entitlementsOnly: { name: 'Team workspaces', slug: 'team-workspaces' },
} as const;

/**
 * The Features of this world and their journals, links included. The flag `new-checkout-flow` and
 * its four fellows serve New checkout, so that linking one of them to another Feature is refused,
 * naming it.
 */
export function linkedFeatureRecords(): FeatureRecord[] {
  const flag = (slug: string) => {
    const known = LINKABLE_FLAGS.find((candidate) => candidate.slug === slug);
    if (!known) {
      throw new Error(`The world of the links has no flag ${slug}`);
    }

    return known;
  };
  const entitlement = (slug: string) => {
    const known = LINKABLE_ENTITLEMENTS.find(
      (candidate) => candidate.slug === slug,
    );
    if (!known) {
      throw new Error(`The world of the links has no entitlement ${slug}`);
    }

    return known;
  };

  return [
    buildFeatureRecord({
      ...LINKED_FEATURES.severalFlags,
      by: ADA,
      description: 'A faster checkout, opened step by step behind five flags.',
      steps: [
        { at: '2026-02-02T09:00:00.000Z', stage: [null, 'PLANNED'] },
        { at: '2026-02-16T10:00:00.000Z', stage: ['PLANNED', 'ALPHA'] },
        { at: '2026-03-02T11:00:00.000Z', by: GRACE, stage: ['ALPHA', 'BETA'] },
        {
          at: '2026-03-03T09:00:00.000Z',
          flagLink: {
            action: 'LINKED',
            flag: flag('new-checkout-flow'),
            role: 'GATING',
          },
        },
        {
          at: '2026-03-04T09:00:00.000Z',
          flagLink: {
            action: 'LINKED',
            flag: flag('checkout-rollout'),
            role: 'GATING',
          },
        },
        {
          at: '2026-03-05T09:00:00.000Z',
          by: GRACE,
          flagLink: {
            action: 'ROLE_CHANGED',
            flag: flag('checkout-rollout'),
            fromRole: 'GATING',
            role: 'ROLLOUT',
          },
        },
        {
          at: '2026-03-06T09:00:00.000Z',
          flagLink: {
            action: 'LINKED',
            flag: flag('checkout-experiment'),
            role: 'AB_TEST',
          },
        },
        {
          at: '2026-03-07T09:00:00.000Z',
          flagLink: {
            action: 'LINKED',
            flag: flag('checkout-kill-switch'),
            role: 'KILL_SWITCH',
          },
        },
        {
          at: '2026-03-08T09:00:00.000Z',
          flagLink: { action: 'LINKED', flag: flag('checkout-banner') },
        },
      ],
      tags: ['billing', 'checkout'],
    }),
    buildFeatureRecord({
      ...LINKED_FEATURES.endedLinks,
      by: GRACE,
      description:
        'Bring records in from a file, with a wizard to map the columns.',
      steps: [
        { at: '2026-01-12T09:00:00.000Z', stage: [null, 'PLANNED'] },
        { at: '2026-01-20T09:00:00.000Z', stage: ['PLANNED', 'GA'] },
        // The flag was deleted afterwards: every entry that names it has no id.
        {
          at: '2026-01-21T09:00:00.000Z',
          flagLink: {
            action: 'LINKED',
            flag: {
              id: null,
              name: 'Legacy importer',
              slug: 'legacy-importer',
            },
            role: 'GATING',
          },
        },
        {
          at: '2026-01-22T09:00:00.000Z',
          entitlementLink: {
            action: 'LINKED',
            entitlement: {
              id: null,
              name: 'Import quota',
              slug: 'import-quota',
            },
          },
        },
        // The Release was deleted afterwards: both entries that name it have no id.
        {
          at: '2026-01-23T09:00:00.000Z',
          carried: { action: 'LINKED', release: DELETED_RELEASE },
        },
        {
          at: '2026-02-10T09:00:00.000Z',
          by: ADA,
          flagLink: {
            action: 'LINKED',
            flag: flag('import-wizard'),
            role: 'ROLLOUT',
          },
        },
        {
          at: '2026-02-10T09:30:00.000Z',
          by: ADA,
          entitlementLink: {
            action: 'LINKED',
            entitlement: entitlement('import-rows'),
          },
        },
        {
          at: '2026-02-20T09:00:00.000Z',
          by: ADA,
          flagLink: {
            action: 'UNLINKED',
            flag: flag('import-wizard'),
            role: 'ROLLOUT',
          },
        },
        {
          at: '2026-02-21T09:00:00.000Z',
          carried: { action: 'LINKED', release: releaseOf('release-1-3-0') },
        },
        {
          at: '2026-02-25T09:00:00.000Z',
          flagLink: {
            action: 'DELETED',
            flag: {
              id: null,
              name: 'Legacy importer',
              slug: 'legacy-importer',
            },
            role: 'GATING',
          },
        },
        {
          at: '2026-02-26T09:00:00.000Z',
          entitlementLink: {
            action: 'DELETED',
            entitlement: {
              id: null,
              name: 'Import quota',
              slug: 'import-quota',
            },
          },
        },
        {
          at: '2026-02-27T09:00:00.000Z',
          carried: { action: 'DELETED', release: DELETED_RELEASE },
        },
        {
          at: '2026-03-02T09:00:00.000Z',
          flagLink: {
            action: 'LINKED',
            flag: flag('import-beta'),
            role: 'ROLLOUT',
          },
        },
        {
          at: '2026-03-05T09:00:00.000Z',
          entitlementLink: {
            action: 'UNLINKED',
            entitlement: entitlement('import-rows'),
          },
        },
        {
          at: '2026-03-13T09:00:00.000Z',
          by: ADA,
          carried: { action: 'LINKED', release: releaseOf('release-1-4-0') },
        },
        {
          at: '2026-03-13T10:00:00.000Z',
          carried: { action: 'UNLINKED', release: releaseOf('release-1-3-0') },
        },
        {
          at: '2026-03-25T10:00:00.000Z',
          carried: { action: 'LINKED', release: releaseOf('release-1-6-0') },
        },
      ],
      tags: ['import'],
    }),
    buildFeatureRecord({
      ...LINKED_FEATURES.entitlementsOnly,
      by: ADA,
      description: 'Several workspaces in one organization, sold by seat.',
      steps: [
        { at: '2025-12-01T09:00:00.000Z', stage: [null, 'PLANNED'] },
        { at: '2025-12-15T09:00:00.000Z', stage: ['PLANNED', 'GA'] },
        {
          at: '2026-01-05T09:00:00.000Z',
          entitlementLink: {
            action: 'LINKED',
            entitlement: entitlement('seats'),
          },
        },
        {
          at: '2026-01-05T09:05:00.000Z',
          entitlementLink: {
            action: 'LINKED',
            entitlement: entitlement('single-sign-on'),
          },
        },
        {
          at: '2026-01-05T09:10:00.000Z',
          entitlementLink: {
            action: 'LINKED',
            entitlement: entitlement('audit-retention'),
          },
        },
      ],
      tags: ['access', 'licensing'],
    }),
  ];
}

/** The same flags as the model of the flags serves them, for a page that serves both. */
export const linkableFlagRecords = () =>
  LINKABLE_FLAGS.map(({ id, name, slug, type }) => ({
    ...buildFeatureFlag({
      id,
      metadata:
        slug in FLAG_BETA_STAGES
          ? { stage: FLAG_BETA_STAGES[slug as keyof typeof FLAG_BETA_STAGES] }
          : {},
      name,
      slug,
      type,
    }),
    description: `What ${name} switches on.`,
  }));

/** The same entitlements as the model of the entitlements serves them. */
export const linkableEntitlementRecords = () =>
  LINKABLE_ENTITLEMENTS.map(({ id, name, slug, type, usageSource }) => ({
    ...buildEntitlement({ id, name, slug, type }),
    ...(usageSource === 'COMBINED_USAGE'
      ? {
          sources: [
            { entitlementSlug: 'seats', weight: '1' },
            { entitlementSlug: 'api-calls', weight: '1' },
          ],
          usageSource,
        }
      : {}),
  }));
