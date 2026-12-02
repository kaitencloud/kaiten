import type { FeatureRelease, User } from '@/api-client';
import { buildFeatureRecord, type FeatureRecord } from '../_support/fixtures';
import type { FeatureCatalogRelease } from '../_support/model/feature-catalog-app-model';

/**
 * The world of the Features of one product, a reporting console: the Features
 * the scenarios of this pack are told from, the people who recorded them and
 * the Releases they came with. The dates are those of the Releases of
 * `release-management.scenarios.ts`, whose slugs and versions these are, so
 * that a spec that serves both shows the same Releases.
 */

export const ADA: User = { id: 'user-ada', name: 'Ada Lovelace' };
export const GRACE: User = { id: 'user-grace', name: 'Grace Hopper' };

/** The instant the world is at: the day after the last thing it records. */
export const FEATURE_CATALOG_CLOCK = '2026-03-26T09:00:00.000Z';

/** The Releases the model knows, each as it names the Release it was changed with. */
export const FEATURE_CATALOG_RELEASES: FeatureCatalogRelease[] = [
  { id: 'release-1-3-0', slug: 'release-1-3-0', version: 'v1.3.0' },
  { id: 'release-1-4-0', slug: 'release-1-4-0', version: 'v1.4.0' },
  { id: 'release-1-5-0-rc1', slug: 'release-1-5-0-rc1', version: 'v1.5.0-rc1' },
  { id: 'release-1-6-0', slug: 'release-1-6-0', version: 'v1.6.0' },
];

const releaseOf = (slug: string): FeatureRelease => {
  const release = FEATURE_CATALOG_RELEASES.find((known) => known.slug === slug);
  if (!release) {
    throw new Error(`The world of the Features has no Release ${slug}`);
  }

  return { ...release };
};

/** A Release that was deleted after a change of stage named it: the entry keeps its slug and its version. */
export const DELETED_RELEASE: FeatureRelease = {
  id: null,
  slug: 'release-1-2-0',
  version: 'v1.2.0',
};

/** What each Feature of the default scenario is there to show. */
export const FEATURES = {
  /** ARCHIVED, and its history names a Release since deleted (its id is null). */
  archivedWithDeletedRelease: { name: 'Slack digest', slug: 'slack-digest' },
  /** GA, created directly there: one entry, so it cannot be deleted. */
  createdAtGa: { name: 'Audit log', slug: 'audit-log' },
  /** BETA, with a CARRIED entry in its history, a kind nothing records yet. */
  carriedEntry: { name: 'Dashboard widgets', slug: 'dashboard-widgets' },
  /** PLANNED after ALPHA: it left PLANNED, so it cannot be deleted. */
  backToPlanned: { name: 'Dark mode', slug: 'dark-mode' },
  /** DEPRECATED. */
  deprecated: { name: 'Legacy XML export', slug: 'legacy-xml-export' },
  /** GA, reached with the Release v1.3.0; its target was removed afterwards. */
  gaWithRelease: { name: 'CSV export', slug: 'csv-export' },
  /** BETA, a name of 97 characters, a description of several lines and twenty tags. */
  longNameAndTwentyTags: {
    name: 'Role-based access control with custom roles, per-project permissions and delegated administration',
    slug: 'role-based-access-control',
  },
  /** PLANNED, never left it, with a target: it can be deleted. */
  neverLeftPlannedWithTarget: { name: 'Saved views', slug: 'saved-views' },
  /** PLANNED, never left it, with no description, no tag and no target: it can be deleted. */
  noDescriptionNoTag: { name: 'Scheduled reports', slug: 'scheduled-reports' },
  /** BETA, whose GA target was postponed twice and then brought forward. */
  targetPostponedTwice: { name: 'Single sign-on', slug: 'single-sign-on' },
  /** ALPHA, with the Release v1.5.0-rc1, and a target that changed stage. */
  targetChangedStage: { name: 'AI summaries', slug: 'ai-summaries' },
} as const;

/** The target of a Feature: the stage it aims at, and the period it aims to reach it in. */
export const aimedAt = (stage: 'ALPHA' | 'BETA' | 'GA', period: string) => ({
  period,
  stage,
});

/** The Features of the default scenario, each told from its journal. */
export function defaultFeatureRecords(): FeatureRecord[] {
  return [
    buildFeatureRecord({
      ...FEATURES.gaWithRelease,
      by: ADA,
      description: 'Export any list of the console as a CSV file.',
      steps: [
        { at: '2026-01-12T09:00:00.000Z', stage: [null, 'PLANNED'] },
        {
          at: '2026-01-12T09:00:00.000Z',
          target: [null, aimedAt('BETA', '2026-Q1')],
        },
        {
          at: '2026-01-26T10:30:00.000Z',
          note: 'Running on the internal tenant.',
          stage: ['PLANNED', 'ALPHA'],
        },
        {
          at: '2026-02-09T14:00:00.000Z',
          by: GRACE,
          note: 'Opened to the design partners.',
          stage: ['ALPHA', 'BETA'],
        },
        {
          at: '2026-02-23T16:00:00.000Z',
          by: GRACE,
          note: 'Shipped with 1.3.0.',
          release: releaseOf('release-1-3-0'),
          stage: ['BETA', 'GA'],
        },
        {
          at: '2026-02-24T09:00:00.000Z',
          by: GRACE,
          target: [aimedAt('BETA', '2026-Q1'), null],
        },
      ],
      tags: ['export', 'reporting'],
      updatedAt: '2026-03-02T11:15:00.000Z',
    }),
    buildFeatureRecord({
      ...FEATURES.targetPostponedTwice,
      by: ADA,
      description:
        "Let a customer's people sign in with their own identity provider.",
      steps: [
        { at: '2025-11-03T09:00:00.000Z', stage: [null, 'PLANNED'] },
        {
          at: '2025-11-03T09:00:00.000Z',
          target: [null, aimedAt('GA', '2026-Q1')],
        },
        {
          at: '2025-12-15T11:00:00.000Z',
          by: GRACE,
          stage: ['PLANNED', 'ALPHA'],
        },
        {
          at: '2026-01-12T10:00:00.000Z',
          target: [aimedAt('GA', '2026-Q1'), aimedAt('GA', '2026-Q2')],
        },
        {
          at: '2026-02-02T15:30:00.000Z',
          by: GRACE,
          note: 'SAML first, OIDC next.',
          stage: ['ALPHA', 'BETA'],
        },
        {
          at: '2026-02-16T09:30:00.000Z',
          target: [aimedAt('GA', '2026-Q2'), aimedAt('GA', '2026-Q3')],
        },
        {
          at: '2026-03-09T13:00:00.000Z',
          target: [aimedAt('GA', '2026-Q3'), aimedAt('GA', '2026-Q2')],
        },
      ],
      tags: ['enterprise', 'security'],
    }),
    buildFeatureRecord({
      ...FEATURES.targetChangedStage,
      by: GRACE,
      description: 'A short summary of every report, written by a model.',
      steps: [
        { at: '2026-02-02T08:30:00.000Z', stage: [null, 'PLANNED'] },
        {
          at: '2026-02-02T08:30:00.000Z',
          target: [null, aimedAt('BETA', '2026-Q2')],
        },
        {
          at: '2026-03-23T10:00:00.000Z',
          note: 'Behind a flag on the release candidate.',
          release: releaseOf('release-1-5-0-rc1'),
          stage: ['PLANNED', 'ALPHA'],
        },
        {
          at: '2026-03-24T11:30:00.000Z',
          by: ADA,
          target: [aimedAt('BETA', '2026-Q2'), aimedAt('GA', '2027')],
        },
      ],
      tags: ['ai', 'reporting'],
    }),
    buildFeatureRecord({
      ...FEATURES.createdAtGa,
      by: ADA,
      description: 'Every change to the organization, who made it and when.',
      steps: [{ at: '2025-09-01T09:00:00.000Z', stage: [null, 'GA'] }],
      tags: ['compliance', 'security'],
      updatedAt: '2026-01-20T08:00:00.000Z',
    }),
    buildFeatureRecord({
      ...FEATURES.backToPlanned,
      by: GRACE,
      description: 'A dark colour theme for the whole console.',
      steps: [
        { at: '2026-01-05T09:00:00.000Z', stage: [null, 'PLANNED'] },
        {
          at: '2026-01-27T11:00:00.000Z',
          by: ADA,
          stage: ['PLANNED', 'ALPHA'],
        },
        {
          at: '2026-02-24T15:00:00.000Z',
          by: ADA,
          note: 'Paused until the design tokens settle.',
          stage: ['ALPHA', 'PLANNED'],
        },
      ],
      tags: ['appearance'],
    }),
    buildFeatureRecord({
      ...FEATURES.neverLeftPlannedWithTarget,
      by: ADA,
      description: 'Name a set of filters and come back to it.',
      steps: [
        { at: '2026-03-10T09:00:00.000Z', stage: [null, 'PLANNED'] },
        {
          at: '2026-03-10T09:00:00.000Z',
          target: [null, aimedAt('ALPHA', '2026-05')],
        },
      ],
      tags: ['productivity'],
    }),
    buildFeatureRecord({
      ...FEATURES.deprecated,
      by: ADA,
      description: 'Superseded by the CSV and JSON exports.',
      steps: [
        { at: '2025-05-12T09:00:00.000Z', stage: [null, 'PLANNED'] },
        { at: '2025-06-02T10:00:00.000Z', stage: ['PLANNED', 'BETA'] },
        {
          at: '2025-07-14T09:30:00.000Z',
          by: GRACE,
          stage: ['BETA', 'GA'],
        },
        {
          at: '2026-02-23T16:30:00.000Z',
          by: GRACE,
          note: 'Replaced by CSV export. Removal planned for the next major version.',
          stage: ['GA', 'DEPRECATED'],
        },
      ],
      tags: ['export', 'legacy'],
    }),
    buildFeatureRecord({
      ...FEATURES.archivedWithDeletedRelease,
      by: GRACE,
      description: 'A daily summary posted to a Slack channel.',
      steps: [
        { at: '2025-10-20T09:00:00.000Z', stage: [null, 'PLANNED'] },
        { at: '2025-11-10T10:00:00.000Z', stage: ['PLANNED', 'ALPHA'] },
        {
          at: '2025-12-01T14:00:00.000Z',
          by: ADA,
          stage: ['ALPHA', 'BETA'],
        },
        {
          at: '2026-01-12T11:00:00.000Z',
          by: ADA,
          note: 'Shipped with 1.2.0.',
          release: DELETED_RELEASE,
          stage: ['BETA', 'GA'],
        },
        {
          at: '2026-03-05T13:00:00.000Z',
          note: 'Replaced by webhooks.',
          stage: ['GA', 'ARCHIVED'],
        },
      ],
      tags: ['integrations', 'slack'],
    }),
    buildFeatureRecord({
      ...FEATURES.noDescriptionNoTag,
      by: GRACE,
      steps: [{ at: '2026-03-16T09:00:00.000Z', stage: [null, 'PLANNED'] }],
    }),
    buildFeatureRecord({
      ...FEATURES.longNameAndTwentyTags,
      by: GRACE,
      description:
        'Define roles that bundle permissions, assign them per project or per team, and let team leads manage their own members without involving an organization administrator. Every assignment is recorded in the audit log, and a role can be previewed before it is applied.',
      steps: [
        { at: '2025-08-18T09:00:00.000Z', stage: [null, 'PLANNED'] },
        {
          at: '2025-08-18T09:00:00.000Z',
          target: [null, aimedAt('GA', '2026-H2')],
        },
        {
          at: '2025-10-06T10:00:00.000Z',
          by: ADA,
          stage: ['PLANNED', 'ALPHA'],
        },
        {
          at: '2026-01-19T14:00:00.000Z',
          by: ADA,
          note: 'Roles and per-project permissions are in; delegated administration is not.',
          stage: ['ALPHA', 'BETA'],
        },
      ],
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
      updatedAt: '2026-03-12T10:00:00.000Z',
    }),
    buildFeatureRecord({
      ...FEATURES.carriedEntry,
      by: ADA,
      description: 'Pin charts and counters to the home page.',
      steps: [
        { at: '2026-03-02T09:00:00.000Z', stage: [null, 'PLANNED'] },
        { at: '2026-03-04T10:00:00.000Z', stage: ['PLANNED', 'ALPHA'] },
        {
          at: '2026-03-16T15:00:00.000Z',
          by: GRACE,
          note: 'Part of the 1.4.0 train.',
          release: releaseOf('release-1-4-0'),
          stage: ['ALPHA', 'BETA'],
        },
        { at: '2026-03-25T09:00:00.000Z', kind: 'CARRIED' },
      ],
      tags: ['dashboard'],
    }),
  ];
}
