import {
  ADA,
  aimedAt,
  buildFeature,
  buildFeatureRecord,
  type FeatureRecordStep,
  featureSeedOf,
  TEST_USER,
} from '../_support/fixtures';
import { EntitlementAppModel } from '../_support/model/entitlement-app-model';
import { FeatureCatalogAppModel } from '../_support/model/feature-catalog-app-model';
import { FeatureFlagAppModel } from '../_support/model/feature-flag-app-model';
import { ReleaseManagementAppModel } from '../_support/model/release-management-app-model';
import {
  GRANTED_INSTANCES,
  LINKABLE_ENTITLEMENTS,
  LINKABLE_FLAGS,
  linkableEntitlementRecords,
  linkableFlagRecords,
  linkedFeatureRecords,
} from './feature-catalog.links-world';
import {
  LONG_LINK_ENTITLEMENTS,
  LONG_LINK_FLAGS,
  LONG_RELEASES,
  longLinkEntitlementRecords,
  longLinkFlagRecords,
  longLinksFeatureRecords,
  longReleaseFeatureRecords,
  longReleaseRecords,
  sevenLinkedFeatureRecords,
} from './feature-catalog.links-long-world';
import {
  defaultFeatureRecords,
  FEATURE_CATALOG_CLOCK,
  FEATURE_CATALOG_RELEASES,
} from './feature-catalog.world';

const world = {
  clock: FEATURE_CATALOG_CLOCK,
  releases: FEATURE_CATALOG_RELEASES,
  user: TEST_USER,
};

/**
 * Eleven Features of one product, each there for a case a screen must draw: the
 * six stages, two that can be deleted and one that cannot though it is PLANNED,
 * one created at GA, one whose target was postponed twice and then brought
 * forward, one with twenty tags and a long name, a Release since deleted and an
 * entry of a Release linked to a Feature. `FEATURES` (feature-catalog.world.ts)
 * says which is which.
 */
export function createFeatureCatalogModel() {
  return new FeatureCatalogAppModel({
    ...world,
    ...featureSeedOf(defaultFeatureRecords()),
  });
}

/**
 * The Features of `createFeatureCatalogModel` and three more that are linked: one to five feature
 * flags in each of the four roles and in none, one with a link of each kind that ended (unlinked,
 * and the flag or the entitlement deleted) beside a live one, and one to three entitlements, two
 * of which Instances are granted. The one with the ended links also has Releases named as carrying
 * it: two live, one of them a Release never deployed, one withdrawn and one deleted. The flags and the entitlements of the organization, linked or
 * free, are those of `createLinkableFlagsModel` and `createLinkableEntitlementsModel`, and the
 * model holds the same for a page that does not serve them. `feature-catalog.links-world.ts` says which is which.
 */
export function createFeatureLinksCatalogModel() {
  return new FeatureCatalogAppModel({
    ...world,
    ...featureSeedOf([...defaultFeatureRecords(), ...linkedFeatureRecords()]),
    entitlements: LINKABLE_ENTITLEMENTS,
    flags: LINKABLE_FLAGS,
    grantedInstances: Object.fromEntries(
      Object.entries(GRANTED_INSTANCES).map(([slug, instances]) => [
        slug,
        [...instances],
      ]),
    ),
  });
}

/** The feature flags of the organization the links of `createFeatureLinksCatalogModel` name, as the flags serve them. */
export function createLinkableFlagsModel() {
  return new FeatureFlagAppModel({ featureFlags: linkableFlagRecords() });
}

/** The entitlements of the organization the links name, as the entitlements serve them. */
export function createLinkableEntitlementsModel() {
  return new EntitlementAppModel({
    entitlements: linkableEntitlementRecords(),
  });
}

/**
 * One Feature linked to two flags and two entitlements whose names no phone has room for, two of
 * them in one word with no place to break, and a flag and an entitlement free to be linked with
 * names as long. `createLongLinkedFlagsModel` and `createLongLinkedEntitlementsModel` serve the
 * same flags and entitlements.
 */
export function createLongLinksFeatureCatalogModel() {
  return new FeatureCatalogAppModel({
    ...world,
    ...featureSeedOf(longLinksFeatureRecords()),
    entitlements: LONG_LINK_ENTITLEMENTS,
    flags: LONG_LINK_FLAGS,
  });
}

/**
 * Features whose names no phone has room for, linked to Releases whose versions are as long.
 * `createLongReleasesModel` serves the same Releases.
 */
export function createLongReleaseLinksCatalogModel() {
  return new FeatureCatalogAppModel({
    ...world,
    releases: LONG_RELEASES,
    ...featureSeedOf(longReleaseFeatureRecords()),
  });
}

/** The Releases of `createLongReleaseLinksCatalogModel`, as the Releases serve them. */
export function createLongReleasesModel() {
  return new ReleaseManagementAppModel({ releases: longReleaseRecords() });
}

/** Seven Features granting the entitlement `seats`, which its page folds behind "Show 2 more features". */
export function createSevenLinkedFeaturesCatalogModel() {
  return new FeatureCatalogAppModel({
    ...world,
    ...featureSeedOf(sevenLinkedFeatureRecords()),
    entitlements: LINKABLE_ENTITLEMENTS,
    flags: LINKABLE_FLAGS,
  });
}

/** The feature flags of `createLongLinksFeatureCatalogModel`, as the flags serve them. */
export function createLongLinkedFlagsModel() {
  return new FeatureFlagAppModel({ featureFlags: longLinkFlagRecords() });
}

/** The entitlements of `createLongLinksFeatureCatalogModel`, as the entitlements serve them. */
export function createLongLinkedEntitlementsModel() {
  return new EntitlementAppModel({
    entitlements: longLinkEntitlementRecords(),
  });
}

/** An organization that declared no Feature yet. */
export function createEmptyFeatureCatalogModel() {
  return new FeatureCatalogAppModel(world);
}

/** The journal of a Feature whose target moved a hundred and twenty times, with three changes of stage between: 125 entries. */
function longJourney(): FeatureRecordStep[] {
  const at = (day: number, hour: number) =>
    new Date(Date.UTC(2025, 5, 2 + day, hour)).toISOString();
  // Seven quarters in turn, so that no move leaves a target where it was.
  const quarter = (turn: number) =>
    aimedAt('GA', `${2026 + Math.floor(turn / 4)}-Q${(turn % 4) + 1}`);
  const stages = { 30: 'ALPHA', 60: 'BETA', 100: 'GA' } as const;
  const steps: FeatureRecordStep[] = [
    { at: at(0, 9), stage: [null, 'PLANNED'] },
    { at: at(0, 9), target: [null, quarter(0)] },
  ];
  let aimed = quarter(0);
  let stage: 'PLANNED' | 'ALPHA' | 'BETA' | 'GA' = 'PLANNED';
  for (let day = 1; day <= 120; day += 1) {
    const next = quarter((day * 3) % 7);
    steps.push({ at: at(day, 9), target: [aimed, next] });
    aimed = next;
    const entered = stages[day as keyof typeof stages];
    if (entered) {
      steps.push({ at: at(day, 12), stage: [stage, entered] });
      stage = entered;
    }
  }

  return steps;
}

/**
 * One Feature, Report builder, whose history holds 125 entries: more than a
 * page of the history in the console, and more than the 50 the API serves
 * unless asked.
 */
export function createLongHistoryFeatureCatalogModel() {
  return new FeatureCatalogAppModel({
    ...world,
    ...featureSeedOf([
      buildFeatureRecord({
        by: ADA,
        description: 'Compose a report from the records of the console.',
        name: 'Report builder',
        slug: 'report-builder',
        steps: longJourney(),
        tags: ['reporting'],
      }),
    ]),
  });
}

/** What the unusual-values scenario holds: who and what each Feature is there to show. */
export const UNUSUAL_FEATURES = {
  /** BETA, with an author known by an id alone, a note on several lines and a year below 1000. */
  oddEntries: { name: 'Odd entries', slug: 'odd-entries' },
  /** The id of the author who has no name. */
  nameless: '3f6c1f0e-9b52-4c0a-8f3a-5d2f0c9b7a11',
  /** PLANNED, with a name, a slug, a description, tags and a note that hold no place to break a line. */
  unbroken: { name: 'N'.repeat(100), slug: 's'.repeat(100) },
} as const;

/**
 * Two Features whose values are valid and unusual: an author the API names by an
 * id alone, a note on several lines, a target in a year below 1000, and a name,
 * a slug, a description, tags and a note of one unbroken word each.
 */
export function createUnusualValuesFeatureCatalogModel() {
  return new FeatureCatalogAppModel({
    ...world,
    ...featureSeedOf([
      buildFeatureRecord({
        ...UNUSUAL_FEATURES.oddEntries,
        by: ADA,
        steps: [
          { at: '2026-01-05T09:00:00.000Z', stage: [null, 'PLANNED'] },
          {
            at: '2026-01-06T09:00:00.000Z',
            target: [null, aimedAt('GA', '0027-03')],
          },
          {
            at: '2026-01-07T09:00:00.000Z',
            by: { id: UNUSUAL_FEATURES.nameless },
            note: 'Line one\nLine two',
            stage: ['PLANNED', 'BETA'],
          },
        ],
      }),
      buildFeatureRecord({
        ...UNUSUAL_FEATURES.unbroken,
        by: ADA,
        description: 'D'.repeat(300),
        steps: [
          { at: '2026-01-05T09:00:00.000Z', stage: [null, 'PLANNED'] },
          {
            at: '2026-01-06T09:00:00.000Z',
            note: 'x'.repeat(300),
            stage: ['PLANNED', 'ALPHA'],
          },
          { at: '2026-01-07T09:00:00.000Z', stage: ['ALPHA', 'PLANNED'] },
        ],
        tags: ['t'.repeat(50)],
      }),
    ]),
  });
}

const ADJECTIVES = [
  'Shared',
  'Scheduled',
  'Custom',
  'Offline',
  'Inline',
  'Bulk',
  'Smart',
  'Secure',
  'Live',
  'Guided',
];
const NOUNS = [
  'dashboards',
  'exports',
  'alerts',
  'filters',
  'imports',
  'comments',
  'reports',
  'widgets',
  'notifications',
  'templates',
  'shortcuts',
  'integrations',
  'permissions',
  'audits',
  'searches',
  'tags',
  'folders',
  'charts',
  'schedules',
  'snapshots',
  'forecasts',
  'segments',
  'annotations',
];
const STAGES = [
  'PLANNED',
  'ALPHA',
  'BETA',
  'GA',
  'DEPRECATED',
  'ARCHIVED',
] as const;

/**
 * 230 Features, which no single request of 200 rows reads: two creations to
 * each day, so that the list is told apart by the id as well as the date, the
 * six stages in turn, a target on one in five. A Feature that is not PLANNED
 * moved there three days after its creation, as its history says.
 */
export function createManyFeaturesCatalogModel() {
  const day = (offset: number, hour: number) =>
    new Date(Date.UTC(2025, 0, 1 + offset, hour)).toISOString();

  return new FeatureCatalogAppModel({
    ...world,
    features: Array.from(
      { length: ADJECTIVES.length * NOUNS.length },
      (_, i) => {
        const adjective = ADJECTIVES[i % ADJECTIVES.length] ?? '';
        const noun = NOUNS[Math.floor(i / ADJECTIVES.length)] ?? '';
        const stage = STAGES[i % STAGES.length] ?? 'PLANNED';
        const createdAt = day(Math.floor(i / 2), 9);

        return buildFeature({
          createdAt,
          name: `${adjective} ${noun}`,
          slug: `${adjective}-${noun}`.toLowerCase(),
          stage,
          stageSince:
            stage === 'PLANNED' ? createdAt : day(Math.floor(i / 2) + 3, 10),
          tags: [adjective.toLowerCase(), noun].sort(),
          target: i % 5 === 0 ? { period: '2027-Q1', stage: 'GA' } : undefined,
        });
      },
    ),
  });
}
