import type { Entitlement, FeatureFlag, User } from '@/api-client';
import {
  buildFeatureRecord,
  DELETED_RELEASE,
  type FeatureRecord,
  featureSeedOf,
  TEST_USER,
} from '../../../../e2e/app/_support/fixtures';
import type {
  FeatureCatalogRelease,
  FeatureCatalogSeed,
} from '../../../../e2e/app/_support/model/feature-catalog-app-model';
import type { ReleaseManagementReleaseRecord } from '../../../../e2e/app/_support/model/release-management-app-model';
import { bySlug } from './by-slug';
import { daysAgo, minutesAgo } from './dates';

type RecordInput = Parameters<typeof buildFeatureRecord>[0];

/**
 * What the Features of the world refer to: the Releases of its release train, and the feature flags
 * and the entitlements they are linked to, which the world declares once.
 */
type FeatureCatalogSources = {
  entitlements: Entitlement[];
  featureFlags: FeatureFlag[];
  instances: Array<{ slug?: string }>;
  releases: ReleaseManagementReleaseRecord[];
};

const ADA: User = { id: 'dev-user-ada', name: 'Ada Lovelace' };
const ALAN: User = { id: 'dev-user-alan', name: 'Alan Turing' };

/** The quarter this many quarters from the one under way, as a target period. */
const quarter = (offset: number) => {
  const now = new Date();
  const index =
    now.getUTCFullYear() * 4 + Math.floor(now.getUTCMonth() / 3) + offset;

  return `${Math.floor(index / 4)}-Q${(index % 4) + 1}`;
};

/**
 * Twelve Features of the product the world's customers license, told with its
 * own words: the entitlements its licenses grant, the flags that open it, the
 * components its Releases ship. Each Feature moved when the Release train says
 * it did: the ones that came with a Release name it, as the console links to
 * it, and Trial extension names one that was deleted since. Some also have
 * Releases named as carrying them: live ones, one withdrawn, and one that was
 * deleted while it was named.
 *
 * Every instant is dated from the moment the console starts, like the rest of
 * the world; each is read once, so that a Feature created and recorded at
 * the same instant carries the same one.
 */
export function createFeatureCatalog({
  entitlements,
  featureFlags,
  instances,
  releases,
}: FeatureCatalogSources): FeatureCatalogSeed &
  ReturnType<typeof featureSeedOf> {
  const known: FeatureCatalogRelease[] = releases.flatMap((release) =>
    release.slug
      ? [{ id: release.id, slug: release.slug, version: release.version }]
      : [],
  );
  const release = (slug: string) => ({ ...bySlug(known, slug) });
  // A link names what it is linked to as the world's flags and entitlements have it.
  const flag = (slug: string) => {
    const { id, name, type } = bySlug(featureFlags, slug);

    return { id, name, slug, type };
  };
  const entitlement = (slug: string) => {
    const { id, name, type } = bySlug(entitlements, slug);

    return { id, name, slug, type: type ?? undefined };
  };
  const records: FeatureRecord[] = [
    buildFeatureRecord({
      by: ADA,
      description:
        'Programmatic access to every record of the product, counted as API Calls.',
      name: 'Public API',
      slug: 'public-api',
      steps: [
        { at: daysAgo(420), stage: [null, 'PLANNED'] },
        { at: daysAgo(400), stage: ['PLANNED', 'ALPHA'] },
        { at: daysAgo(380), by: ALAN, stage: ['ALPHA', 'BETA'] },
        {
          at: daysAgo(360),
          by: ALAN,
          note: 'Open to every license.',
          stage: ['BETA', 'GA'],
        },
      ],
      tags: ['api', 'platform'],
    }),
    buildFeatureRecord({
      by: ALAN,
      description: 'Named users who can sign in, capped by license.',
      name: 'Seats',
      slug: 'seats',
      steps: [
        { at: daysAgo(300), stage: [null, 'GA'] },
        {
          at: daysAgo(299),
          entitlementLink: {
            action: 'LINKED',
            entitlement: entitlement('seats'),
          },
        },
      ],
      tags: ['access', 'licensing'],
    }),
    buildFeatureRecord({
      by: ADA,
      description:
        'Usage and revenue dashboards, on the Business and Enterprise licenses.',
      name: 'Advanced analytics',
      slug: 'advanced-analytics',
      steps: [
        { at: daysAgo(150), stage: [null, 'PLANNED'] },
        { at: daysAgo(130), stage: ['PLANNED', 'ALPHA'] },
        { at: daysAgo(100), by: ALAN, stage: ['ALPHA', 'BETA'] },
        {
          at: daysAgo(88),
          by: ALAN,
          note: 'Part of the Business license.',
          release: release('release-1-3-0'),
          stage: ['BETA', 'GA'],
        },
        {
          at: daysAgo(87),
          entitlementLink: {
            action: 'LINKED',
            entitlement: entitlement('advanced-analytics'),
          },
        },
        {
          at: daysAgo(86),
          carried: { action: 'LINKED', release: release('release-1-3-0') },
        },
        {
          at: daysAgo(32),
          carried: { action: 'LINKED', release: release('release-1-4-0') },
        },
      ],
      tags: ['analytics', 'premium'],
    }),
    buildFeatureRecord({
      by: ALAN,
      description: 'Answers from the support team within four hours.',
      name: 'Priority support',
      slug: 'priority-support',
      steps: [
        { at: daysAgo(220), stage: [null, 'PLANNED'] },
        {
          at: daysAgo(200),
          by: ADA,
          note: 'A service, sold with the Enterprise license.',
          stage: ['PLANNED', 'GA'],
        },
        {
          at: daysAgo(199),
          entitlementLink: {
            action: 'LINKED',
            entitlement: entitlement('priority-support'),
          },
        },
      ],
      tags: ['service', 'support'],
    }),
    buildFeatureRecord(notificationHub(release('release-1-4-0'))),
    buildFeatureRecord(newCheckout(release('release-1-4-0'), flag)),
    buildFeatureRecord(
      reportExports(
        release('release-1-5-0-rc1'),
        release('release-1-4-0'),
        entitlement,
      ),
    ),
    buildFeatureRecord(aiCredits(release('release-1-5-0-rc1'))),
    buildFeatureRecord(homepageRedesign(flag)),
    buildFeatureRecord(singleSignOn()),
    buildFeatureRecord({
      by: ALAN,
      description: 'Superseded by usage reports with an idempotency key.',
      name: 'Usage reporting API v1',
      slug: 'usage-api-v1',
      steps: [
        { at: daysAgo(500), stage: [null, 'PLANNED'] },
        { at: daysAgo(480), stage: ['PLANNED', 'GA'] },
        {
          at: daysAgo(40),
          by: ADA,
          note: 'Report usage with an idempotency key instead.',
          stage: ['GA', 'DEPRECATED'],
        },
      ],
      tags: ['api', 'legacy', 'usage'],
    }),
    buildFeatureRecord({
      by: ADA,
      description: 'Extend a trial by hand, from the page of its customer.',
      name: 'Trial extension',
      slug: 'trial-extension',
      steps: [
        { at: daysAgo(400), stage: [null, 'PLANNED'] },
        { at: daysAgo(380), by: ALAN, stage: ['PLANNED', 'BETA'] },
        {
          at: daysAgo(350),
          by: ALAN,
          note: 'Shipped with 1.2.0.',
          release: DELETED_RELEASE,
          stage: ['BETA', 'GA'],
        },
        {
          at: daysAgo(340),
          carried: { action: 'LINKED', release: DELETED_RELEASE },
        },
        {
          at: daysAgo(100),
          carried: { action: 'DELETED', release: DELETED_RELEASE },
        },
        {
          at: daysAgo(20),
          note: 'Trials renew themselves now.',
          stage: ['GA', 'ARCHIVED'],
        },
      ],
      tags: ['trial'],
    }),
  ];

  return {
    clock: minutesAgo(5),
    ...featureSeedOf(records),
    // Instances are granted the seats a Feature is linked to: archiving Seats says how many.
    grantedInstances: {
      seats: instances.flatMap(({ slug }) => (slug ? [slug] : [])).slice(0, 3),
    },
    releases: known,
    user: TEST_USER,
  };
}

function notificationHub(carrier: FeatureCatalogRelease): RecordInput {
  return {
    by: ALAN,
    description: 'Sends every e-mail and in-app notification of the product.',
    name: 'Notification hub',
    slug: 'notification-hub',
    steps: [
      { at: daysAgo(80), stage: [null, 'PLANNED'] },
      { at: daysAgo(62), by: ADA, stage: ['PLANNED', 'ALPHA'] },
      { at: daysAgo(45), by: ADA, stage: ['ALPHA', 'BETA'] },
      {
        at: daysAgo(30),
        note: 'Joined the 1.4.0 release.',
        release: { ...carrier },
        stage: ['BETA', 'GA'],
      },
    ],
    tags: ['notifications', 'platform'],
  };
}

type FlagOf = (slug: string) => {
  id: string;
  name: string;
  slug: string;
  type: FeatureFlag['type'];
};

function newCheckout(
  carrier: FeatureCatalogRelease,
  flag: FlagOf,
): RecordInput {
  return {
    by: ADA,
    description: 'A faster checkout for the self-serve plans.',
    name: 'New checkout',
    slug: 'new-checkout',
    steps: [
      { at: daysAgo(55), stage: [null, 'PLANNED'] },
      { at: daysAgo(40), stage: ['PLANNED', 'ALPHA'] },
      {
        at: daysAgo(28),
        by: ALAN,
        note: 'Piloted with Globex.',
        release: { ...carrier },
        stage: ['ALPHA', 'BETA'],
      },
      {
        at: daysAgo(27),
        flagLink: {
          action: 'LINKED',
          flag: flag('new-checkout'),
          role: 'ROLLOUT',
        },
      },
      {
        at: daysAgo(26),
        carried: { action: 'LINKED', release: { ...carrier } },
      },
    ],
    tags: ['billing', 'checkout'],
  };
}

/** v1.4.0 was named for it by mistake, then withdrawn: the release candidate is what carries it. */
function reportExports(
  carrier: FeatureCatalogRelease,
  withdrawn: FeatureCatalogRelease,
  entitlement: (slug: string) => {
    id: string;
    name: string;
    slug: string;
    type?: NonNullable<Entitlement['type']>;
  },
): RecordInput {
  const planned = daysAgo(60);

  return {
    by: ADA,
    description: 'Export a report as a file, counted per billing period.',
    name: 'Report exports',
    slug: 'report-exports',
    steps: [
      { at: planned, stage: [null, 'PLANNED'] },
      {
        at: planned,
        target: [null, { period: quarter(0), stage: 'BETA' }],
      },
      { at: daysAgo(40), stage: ['PLANNED', 'ALPHA'] },
      {
        at: daysAgo(8),
        by: ALAN,
        note: 'On staging with the release candidate.',
        release: { ...carrier },
        stage: ['ALPHA', 'BETA'],
      },
      {
        at: daysAgo(6),
        target: [
          { period: quarter(0), stage: 'BETA' },
          { period: quarter(1), stage: 'GA' },
        ],
      },
      {
        at: daysAgo(5),
        entitlementLink: {
          action: 'LINKED',
          entitlement: entitlement('report-exports'),
        },
      },
      {
        at: daysAgo(4),
        entitlementLink: {
          action: 'LINKED',
          entitlement: entitlement('api-calls'),
        },
      },
      {
        at: daysAgo(2),
        entitlementLink: {
          action: 'UNLINKED',
          entitlement: entitlement('api-calls'),
        },
      },
      {
        at: daysAgo(2),
        carried: { action: 'LINKED', release: { ...withdrawn } },
      },
      {
        at: daysAgo(1),
        carried: { action: 'UNLINKED', release: { ...withdrawn } },
      },
      {
        at: daysAgo(1),
        carried: { action: 'LINKED', release: { ...carrier } },
      },
    ],
    tags: ['exports', 'reporting'],
  };
}

function aiCredits(carrier: FeatureCatalogRelease): RecordInput {
  const planned = daysAgo(50);

  return {
    by: ALAN,
    description: 'Prepaid credits that pay for the model calls of an instance.',
    name: 'AI credits',
    slug: 'ai-credits',
    steps: [
      { at: planned, stage: [null, 'PLANNED'] },
      {
        at: planned,
        target: [null, { period: quarter(2), stage: 'GA' }],
      },
      {
        at: daysAgo(20),
        by: ADA,
        note: 'Priced from the rate card.',
        stage: ['PLANNED', 'ALPHA'],
      },
      {
        at: daysAgo(9),
        by: ADA,
        release: { ...carrier },
        stage: ['ALPHA', 'BETA'],
      },
    ],
    tags: ['ai', 'billing'],
  };
}

/** Its beta was aimed at this quarter, then the next, then the one after: postponed twice. */
function homepageRedesign(flag: FlagOf): RecordInput {
  const planned = daysAgo(70);

  return {
    by: ADA,
    description: 'A redesigned homepage, opened in steps behind a flag.',
    name: 'Homepage redesign',
    slug: 'homepage-redesign',
    steps: [
      { at: planned, stage: [null, 'PLANNED'] },
      {
        at: planned,
        target: [null, { period: quarter(0), stage: 'BETA' }],
      },
      { at: daysAgo(30), by: ALAN, stage: ['PLANNED', 'ALPHA'] },
      {
        at: daysAgo(29),
        flagLink: {
          action: 'LINKED',
          flag: flag('homepage-redesign'),
          role: 'GATING',
        },
      },
      {
        at: daysAgo(15),
        target: [
          { period: quarter(0), stage: 'BETA' },
          { period: quarter(1), stage: 'BETA' },
        ],
      },
      {
        at: daysAgo(3),
        target: [
          { period: quarter(1), stage: 'BETA' },
          { period: quarter(2), stage: 'BETA' },
        ],
      },
    ],
    tags: ['design'],
  };
}

/** Never left PLANNED, and has a target: it can be deleted. */
function singleSignOn(): RecordInput {
  const planned = daysAgo(25);

  return {
    by: ADA,
    description:
      "Let a customer's people sign in with their own identity provider.",
    name: 'Single sign-on',
    slug: 'single-sign-on',
    steps: [
      { at: planned, stage: [null, 'PLANNED'] },
      { at: planned, target: [null, { period: quarter(2), stage: 'GA' }] },
    ],
    tags: ['enterprise', 'security'],
  };
}
