import type { User } from '@/api-client';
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

/** What the Features of the world refer to: the Releases of its release train. */
type FeatureCatalogSources = { releases: ReleaseManagementReleaseRecord[] };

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
 * it, and Trial extension names one that was deleted since.
 *
 * Every instant is dated from the moment the console starts, like the rest of
 * the world; each is read once, so that a Feature created and recorded at
 * the same instant carries the same one.
 */
export function createFeatureCatalog({
  releases,
}: FeatureCatalogSources): FeatureCatalogSeed &
  ReturnType<typeof featureSeedOf> {
  const known: FeatureCatalogRelease[] = releases.flatMap((release) =>
    release.slug
      ? [{ id: release.id, slug: release.slug, version: release.version }]
      : [],
  );
  const release = (slug: string) => ({ ...bySlug(known, slug) });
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
      steps: [{ at: daysAgo(300), stage: [null, 'GA'] }],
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
      ],
      tags: ['service', 'support'],
    }),
    buildFeatureRecord(notificationHub(release('release-1-4-0'))),
    buildFeatureRecord(newCheckout(release('release-1-4-0'))),
    buildFeatureRecord(reportExports(release('release-1-5-0-rc1'))),
    buildFeatureRecord(aiCredits(release('release-1-5-0-rc1'))),
    buildFeatureRecord(homepageRedesign()),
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

function newCheckout(carrier: FeatureCatalogRelease): RecordInput {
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
    ],
    tags: ['billing', 'checkout'],
  };
}

function reportExports(carrier: FeatureCatalogRelease): RecordInput {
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
function homepageRedesign(): RecordInput {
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
