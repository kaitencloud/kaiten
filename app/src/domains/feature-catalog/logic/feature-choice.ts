import type { Feature } from '@/api-client';
import { type FeatureStage, isFeatureStage } from './feature-stage';

/**
 * What a picker shows of each Feature it offers: its name and its stage, with its slug too when
 * another Feature offered has the same name. It is one line of text, which the picker also searches.
 * `stageName` says a stage in the language it is read in.
 */
export function featureChoiceLabelOf(
  offered: readonly Feature[],
  stageName: (stage: FeatureStage) => string,
): (feature: Feature) => string {
  const names = new Set<string>();
  const shared = new Set<string>();
  for (const { name } of offered) {
    if (names.has(name)) {
      shared.add(name);
    }
    names.add(name);
  }

  return ({ name, slug, stage }) => {
    const told = shared.has(name) ? `${name} (${slug})` : name;

    return isFeatureStage(stage) ? `${told} · ${stageName(stage)}` : told;
  };
}
