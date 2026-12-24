import type { Feature } from '@/api-client';
import { type FeatureStage, isFeatureStage } from './feature-stage';

/**
 * What each of the `listed` Features is called where their names have to tell them apart: its
 * name, with its slug too when another of them has the same name.
 */
export function featureNameAmong(
  listed: readonly Feature[],
): (feature: Pick<Feature, 'name' | 'slug'>) => string {
  const names = new Set<string>();
  const shared = new Set<string>();
  for (const { name } of listed) {
    if (names.has(name)) {
      shared.add(name);
    }
    names.add(name);
  }

  return ({ name, slug }) => (shared.has(name) ? `${name} (${slug})` : name);
}

/**
 * What a picker shows of each Feature it offers: its name and its stage, with its slug too when
 * another Feature offered has the same name. It is one line of text, which the picker also searches.
 * `stageName` says a stage in the language it is read in.
 */
export function featureChoiceLabelOf(
  offered: readonly Feature[],
  stageName: (stage: FeatureStage) => string,
): (feature: Feature) => string {
  const nameOf = featureNameAmong(offered);

  return (feature) => {
    const { stage } = feature;
    const told = nameOf(feature);

    return isFeatureStage(stage) ? `${told} · ${stageName(stage)}` : told;
  };
}
