import type { Feature } from '@/api-client';

/**
 * A stage of a Feature's lifecycle. The contract types the member optional on the
 * object and always sends it, so this is the type once the member is known to be there.
 */
export type FeatureStage = NonNullable<Feature['stage']>;

// The position of each stage in the lifecycle. A stage the contract gains is a type
// error here, and so in every table below that is keyed by `FeatureStage`.
const STAGE_RANKS = {
  PLANNED: 0,
  ALPHA: 1,
  BETA: 2,
  GA: 3,
  DEPRECATED: 4,
  ARCHIVED: 5,
} as const satisfies Record<FeatureStage, number>;

/** The six stages in lifecycle order: the order a picker offers and a list sorts by. */
export const FEATURE_STAGES: readonly FeatureStage[] = (
  Object.keys(STAGE_RANKS) as FeatureStage[]
).sort((a, b) => STAGE_RANKS[a] - STAGE_RANKS[b]);

/** The position of a stage in the lifecycle, 0 for PLANNED: the key a list sorts a column of stages by. */
export const featureStageRank = (stage: FeatureStage): number =>
  STAGE_RANKS[stage];

/** Whether a value, read from a filter or an address for instance, is a stage of the contract. */
export const isFeatureStage = (value: unknown): value is FeatureStage =>
  typeof value === 'string' && Object.hasOwn(STAGE_RANKS, value);

// Written out in full, since no check reads a key built from a value at run time.
export const FEATURE_STAGE_LABEL_KEYS = {
  PLANNED: 'Features.FeatureCatalog.stage.PLANNED',
  ALPHA: 'Features.FeatureCatalog.stage.ALPHA',
  BETA: 'Features.FeatureCatalog.stage.BETA',
  GA: 'Features.FeatureCatalog.stage.GA',
  DEPRECATED: 'Features.FeatureCatalog.stage.DEPRECATED',
  ARCHIVED: 'Features.FeatureCatalog.stage.ARCHIVED',
} as const satisfies Record<FeatureStage, string>;
