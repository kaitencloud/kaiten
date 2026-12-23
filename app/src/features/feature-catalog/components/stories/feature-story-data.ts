import { HttpResponse } from 'msw';
import type { Feature, FeatureHistoryEntry } from '@/api-client';
import { handleGetFeature } from '@/api-client/msw.gen';
import {
  type HistoryHandlerOptions,
  handleFeatureHistory,
} from '@/test-fixtures/feature-history-handler';
import {
  ADA,
  aimedAt,
  buildFeature,
  buildFeatureRecord,
  DELETED_RELEASE,
  type FeatureRecordStep,
  GRACE,
} from '@/test-fixtures/storybook-feature-catalog-fixtures';

/** What the stories of the Features show: a product's Features, and the journals of a few of them. */

/** The Features of the list, newest created first, as the API lists them. */
export const LIST_FEATURES: Feature[] = [
  buildFeature({
    createdAt: '2026-03-16T09:00:00.000Z',
    name: 'Scheduled reports',
    slug: 'scheduled-reports',
  }),
  buildFeature({
    createdAt: '2026-03-10T09:00:00.000Z',
    name: 'Saved views',
    slug: 'saved-views',
    tags: ['productivity'],
    target: aimedAt('ALPHA', '2026-05'),
  }),
  buildFeature({
    createdAt: '2026-02-02T08:30:00.000Z',
    name: 'AI summaries',
    slug: 'ai-summaries',
    stage: 'ALPHA',
    stageSince: '2026-03-23T10:00:00.000Z',
    tags: ['ai', 'reporting'],
    target: aimedAt('GA', '2027'),
  }),
  buildFeature({
    createdAt: '2026-01-12T09:00:00.000Z',
    name: 'CSV export',
    slug: 'csv-export',
    stage: 'GA',
    stageSince: '2026-02-23T16:00:00.000Z',
    tags: ['export', 'reporting'],
  }),
  buildFeature({
    createdAt: '2025-11-03T09:00:00.000Z',
    name: 'Single sign-on',
    slug: 'single-sign-on',
    stage: 'BETA',
    stageSince: '2026-02-02T15:30:00.000Z',
    tags: ['enterprise', 'security'],
    target: aimedAt('GA', '2026-Q2'),
  }),
  buildFeature({
    createdAt: '2025-10-20T09:00:00.000Z',
    name: 'Slack digest',
    slug: 'slack-digest',
    stage: 'ARCHIVED',
    stageSince: '2026-03-05T13:00:00.000Z',
    tags: ['integrations', 'slack'],
  }),
  buildFeature({
    createdAt: '2025-08-18T09:00:00.000Z',
    name: 'Role-based access control with custom roles, per-project permissions and delegated administration',
    slug: 'role-based-access-control',
    stage: 'BETA',
    stageSince: '2026-01-19T14:00:00.000Z',
    tags: [
      'access',
      'admin',
      'audit',
      'compliance',
      'delegation',
      'enterprise',
      'governance',
      'groups',
      'identity',
      'invitations',
      'least-privilege',
      'organization',
      'permissions',
      'policies',
      'projects',
      'roles',
      'security',
      'teams',
      'users',
      'workspaces',
    ],
    target: aimedAt('GA', '2026-H2'),
  }),
  buildFeature({
    createdAt: '2025-05-12T09:00:00.000Z',
    name: 'Legacy XML export',
    slug: 'legacy-xml-export',
    stage: 'DEPRECATED',
    stageSince: '2026-02-23T16:30:00.000Z',
    tags: ['export', 'legacy'],
  }),
];

// The flags and the entitlement the journal of the Feature below links, as an entry names them.
const NEW_LOGIN = { id: 'feature-flag-new-login', name: 'New login', slug: 'new-login' };
const SSO_BANNER = { id: 'feature-flag-sso-banner', name: 'SSO banner', slug: 'sso-banner' };
const SSO_SEATS = { id: 'entitlement-sso-seats', name: 'SSO seats', slug: 'sso-seats' };
const V140 = { id: 'release-1-4-0', slug: 'release-1-4-0', version: 'v1.4.0' };

/**
 * A Feature with a row of every kind in its timeline, oldest first as it was recorded: the
 * creation and the target set with it, a move with the Release it came with and a note, a
 * target postponed, brought forward, changed and removed, a move with a Release that was
 * deleted since, a CARRIED entry that names no Release, which the timeline has no words for, a
 * flag linked with a role and without one, a role changed from a role to another, from none and
 * to none, a flag unlinked and one deleted, an entitlement linked and unlinked, and two Releases
 * linked, one then unlinked and the other deleted. An entry that names a Release is dated after
 * the Release was declared, v1.4.0 on 12 March 2026.
 */
export const EVERY_ROW = buildFeatureRecord({
  by: ADA,
  description: 'Let a customer’s people sign in with their own identity provider.',
  name: 'Single sign-on',
  slug: 'single-sign-on',
  steps: [
    { at: '2025-11-03T09:00:00.000Z', stage: [null, 'PLANNED'] },
    { at: '2025-11-03T09:00:00.000Z', target: [null, aimedAt('GA', '2026-Q1')] },
    { at: '2025-12-15T11:00:00.000Z', by: GRACE, stage: ['PLANNED', 'ALPHA'] },
    {
      at: '2026-01-12T10:00:00.000Z',
      target: [aimedAt('GA', '2026-Q1'), aimedAt('GA', '2026-Q2')],
    },
    {
      at: '2026-03-12T15:30:00.000Z',
      by: GRACE,
      note: 'SAML first, OIDC next.',
      release: V140,
      stage: ['ALPHA', 'BETA'],
    },
    {
      at: '2026-03-13T09:30:00.000Z',
      target: [aimedAt('GA', '2026-Q2'), aimedAt('GA', '2026-Q3')],
    },
    {
      at: '2026-03-16T13:00:00.000Z',
      target: [aimedAt('GA', '2026-Q3'), aimedAt('GA', '2026-Q2')],
    },
    {
      at: '2026-03-17T10:00:00.000Z',
      by: GRACE,
      note: 'Shipped with 1.2.0.',
      release: DELETED_RELEASE,
      stage: ['BETA', 'GA'],
    },
    {
      at: '2026-03-18T09:00:00.000Z',
      target: [aimedAt('GA', '2026-Q2'), aimedAt('BETA', '2026-Q4')],
    },
    {
      at: '2026-03-20T09:00:00.000Z',
      target: [aimedAt('BETA', '2026-Q4'), null],
    },
    { at: '2026-03-25T09:00:00.000Z', kind: 'CARRIED' },
    {
      at: '2026-03-26T09:00:00.000Z',
      flagLink: { action: 'LINKED', flag: NEW_LOGIN, role: 'GATING' },
    },
    {
      at: '2026-03-26T10:00:00.000Z',
      flagLink: {
        action: 'ROLE_CHANGED',
        flag: NEW_LOGIN,
        fromRole: 'GATING',
        role: 'KILL_SWITCH',
      },
    },
    {
      at: '2026-03-27T09:00:00.000Z',
      flagLink: { action: 'LINKED', flag: SSO_BANNER },
    },
    {
      at: '2026-03-27T10:00:00.000Z',
      flagLink: { action: 'ROLE_CHANGED', flag: SSO_BANNER, role: 'ROLLOUT' },
    },
    {
      at: '2026-03-27T11:00:00.000Z',
      flagLink: {
        action: 'ROLE_CHANGED',
        flag: SSO_BANNER,
        fromRole: 'ROLLOUT',
      },
    },
    {
      at: '2026-03-30T09:00:00.000Z',
      flagLink: {
        action: 'DELETED',
        flag: { ...NEW_LOGIN, id: null },
        role: 'KILL_SWITCH',
      },
    },
    {
      at: '2026-03-30T10:00:00.000Z',
      flagLink: { action: 'UNLINKED', flag: SSO_BANNER },
    },
    {
      at: '2026-03-31T09:00:00.000Z',
      entitlementLink: { action: 'LINKED', entitlement: SSO_SEATS },
    },
    {
      at: '2026-03-31T10:00:00.000Z',
      entitlementLink: { action: 'UNLINKED', entitlement: SSO_SEATS },
    },
    {
      at: '2026-04-01T09:00:00.000Z',
      carried: { action: 'LINKED', release: V140 },
    },
    // Deleted afterwards: both entries that name it have no id.
    {
      at: '2026-04-01T10:00:00.000Z',
      carried: { action: 'LINKED', release: DELETED_RELEASE },
    },
    {
      at: '2026-04-02T09:00:00.000Z',
      carried: { action: 'UNLINKED', release: V140 },
    },
    {
      at: '2026-04-03T09:00:00.000Z',
      carried: { action: 'DELETED', release: DELETED_RELEASE },
    },
  ],
  tags: ['enterprise', 'security'],
});

/** A Feature that never left Planned and carries nothing optional. */
export const NOTHING_OPTIONAL = buildFeatureRecord({
  by: GRACE,
  name: 'Scheduled reports',
  slug: 'scheduled-reports',
  steps: [{ at: '2026-03-16T09:00:00.000Z', stage: [null, 'PLANNED'] }],
});

/** A Feature with a long name, twenty tags and a long description. */
export const LONG_NAME = buildFeatureRecord({
  by: GRACE,
  description:
    'Define roles that bundle permissions, assign them per project or per team, and let team leads manage their own members without involving an organization administrator. Every assignment is recorded in the audit log, and a role can be previewed before it is applied.',
  name: 'Role-based access control with custom roles, per-project permissions and delegated administration',
  slug: 'role-based-access-control',
  steps: [
    { at: '2025-08-18T09:00:00.000Z', stage: [null, 'PLANNED'] },
    { at: '2025-08-18T09:00:00.000Z', target: [null, aimedAt('GA', '2026-H2')] },
    { at: '2025-10-06T10:00:00.000Z', by: ADA, stage: ['PLANNED', 'ALPHA'] },
    {
      at: '2026-01-19T14:00:00.000Z',
      by: ADA,
      note: 'Roles and per-project permissions are in; delegated administration is not.',
      stage: ['ALPHA', 'BETA'],
    },
  ],
  tags: LIST_FEATURES[6]?.tags,
});

/** A Feature of 125 entries: a creation, and its target moved a hundred and twenty-four times. */
export const LONG_HISTORY = buildFeatureRecord({
  by: ADA,
  name: 'Report builder',
  slug: 'report-builder',
  steps: [
    { at: '2025-06-02T09:00:00.000Z', stage: [null, 'PLANNED'] },
    { at: '2025-06-02T09:00:00.000Z', target: [null, aimedAt('GA', '2026-Q1')] },
    ...Array.from({ length: 123 }, (_, index): FeatureRecordStep => {
      const early = aimedAt('GA', '2026-Q1');
      const late = aimedAt('GA', '2026-Q2');

      return {
        at: new Date(Date.UTC(2025, 5, 3 + index, 9)).toISOString(),
        target: index % 2 === 0 ? [early, late] : [late, early],
      };
    }),
  ],
});

/** The history as the API serves it: the last thing recorded first. */
export const newestFirst = (
  history: readonly FeatureHistoryEntry[],
): FeatureHistoryEntry[] => [...history].reverse();

/**
 * What a Feature and its history answer, a page of `pageSize` entries at a time with the
 * position of the next one as the cursor. `refuse` says which reads the API refuses, by the
 * cursor they carry (`null` for the first page), and with what.
 */
export function featureHandlers(
  record: { feature: Feature; history: FeatureHistoryEntry[] },
  options: Pick<HistoryHandlerOptions, 'pageSize' | 'refuse'> = {},
) {
  return [
    handleGetFeature({ body: record.feature }),
    handleFeatureHistory(newestFirst(record.history), options),
  ];
}

/** What the API answers a read it refuses: a problem document. */
export const unavailable = (detail: string) =>
  HttpResponse.json(
    { code: 'UNAVAILABLE', detail, status: 503 },
    { status: 503 },
  );
