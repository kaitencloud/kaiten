import type { Feature } from '@/api-client';
import {
  compareFeaturePeriods,
  featureStageRank,
} from '@/domains/feature-catalog';

/** The tags of a Feature. The contract types them optional and always sends them. */
export const featureTags = (feature: Feature): readonly string[] =>
  feature.tags ?? [];

/**
 * The tags of the Features, each once and in alphabetical order: what the tag filter of the
 * list offers and what the tags field of a form suggests.
 */
export const featureTagList = (features: readonly Feature[]): string[] =>
  [...new Set(features.flatMap(featureTags))].sort();

/** How a Feature is got rid of: deleted, archived, or already archived. */
type FeatureExit = 'archive' | 'archived' | 'delete';

/**
 * The way out of a Feature, which its page and its row each draw the control for: deleted
 * while the API says it can be, otherwise archived, which a Feature already at ARCHIVED has
 * nothing left to do for. A Feature that left Planned and came back is not `deletable` either:
 * only the API knows it.
 */
export const featureExit = (feature: Feature): FeatureExit => {
  if (feature.deletable) {
    return 'delete';
  }

  return feature.stage === 'ARCHIVED' ? 'archived' : 'archive';
};

/**
 * What a column of stages sorts by: the lifecycle, PLANNED first, not the alphabet. A
 * Feature the API sent without a stage has none, and the table sorts it last in either
 * direction.
 */
export const featureStageSortKey = (feature: Feature): number | undefined =>
  feature.stage === undefined ? undefined : featureStageRank(feature.stage);

/**
 * What a column of targets sorts by: the period the target aims at. A Feature with no
 * target has none, and the table sorts it last in either direction.
 */
export const featureTargetSortKey = (feature: Feature): string | undefined =>
  feature.target?.period;

/**
 * Orders two target periods by the end of the period, then its start: the order of
 * `compareFeaturePeriods`, so that `2027-Q3` comes before `2027`. A value that is not a
 * period ties with every other, so that a spelling this build does not know stays where
 * the API put it.
 */
export const compareTargetPeriods = (a: string, b: string): number =>
  compareFeaturePeriods(a, b) ?? 0;
