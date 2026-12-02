import {
  buildFeature,
  buildFeatureRecord,
  type FeatureRecordStep,
  featureSeedOf,
  TEST_USER,
} from '../_support/fixtures';
import { FeatureCatalogAppModel } from '../_support/model/feature-catalog-app-model';
import {
  ADA,
  aimedAt,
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
 * entry of a kind nothing records yet. `FEATURES` (feature-catalog.world.ts)
 * says which is which.
 */
export function createFeatureCatalogModel() {
  return new FeatureCatalogAppModel({
    ...world,
    ...featureSeedOf(defaultFeatureRecords()),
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
