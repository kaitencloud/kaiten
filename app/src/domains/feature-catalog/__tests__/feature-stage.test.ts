import { describe, expect, it } from 'vite-plus/test';
import {
  zFeature,
  zFeatureStageChange,
  zFeatureTarget,
} from '@/api-client/zod.gen';
import en from '@/lib/i18n/locales/en';
import fr from '@/lib/i18n/locales/fr';
import {
  FEATURE_STAGE_LABEL_KEYS,
  FEATURE_STAGES,
  featureStageRank,
  isFeatureStage,
} from '../logic';

// `unknown` rather than `typeof en`: each locale infers its own string-literal
// types, so fr is not assignable to en's shape even though the trees match.
const lookup = (locale: unknown, key: string): unknown =>
  key
    .split('.')
    .reduce<unknown>(
      (node, segment) =>
        node && typeof node === 'object'
          ? (node as Record<string, unknown>)[segment]
          : undefined,
      locale,
    );

const LABELS = {
  en: {
    ALPHA: 'Alpha',
    ARCHIVED: 'Archived',
    BETA: 'Beta',
    DEPRECATED: 'Deprecated',
    GA: 'Generally available',
    PLANNED: 'Planned',
  },
  fr: {
    ALPHA: 'Alpha',
    ARCHIVED: 'Archivée',
    BETA: 'Bêta',
    DEPRECATED: 'Dépréciée',
    GA: 'Disponible',
    PLANNED: 'Planifiée',
  },
} as const;

describe('FEATURE_STAGES', () => {
  it('lists the six stages in lifecycle order', () => {
    expect(FEATURE_STAGES).toEqual([
      'PLANNED',
      'ALPHA',
      'BETA',
      'GA',
      'DEPRECATED',
      'ARCHIVED',
    ]);
  });

  it('lists the stages the contract has, no more and no fewer: those of a Feature, which `FeatureStage` is taken from, and those a target and a change of stage name', () => {
    const stages = [...FEATURE_STAGES].sort();

    expect(stages).toEqual([...zFeature.shape.stage.unwrap().options].sort());
    expect(stages).toEqual([...zFeatureTarget.shape.stage.options].sort());
    expect(stages).toEqual([...zFeatureStageChange.shape.stage.options].sort());
  });
});

describe('featureStageRank', () => {
  it('gives each stage its position in the lifecycle, from 0', () => {
    expect(FEATURE_STAGES.map(featureStageRank)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('sorts a list of stages by lifecycle, not by name', () => {
    const shuffled = [
      'GA',
      'ARCHIVED',
      'PLANNED',
      'DEPRECATED',
      'BETA',
    ] as const;

    expect(
      [...shuffled].sort((a, b) => featureStageRank(a) - featureStageRank(b)),
    ).toEqual(['PLANNED', 'BETA', 'GA', 'DEPRECATED', 'ARCHIVED']);
  });
});

describe('isFeatureStage', () => {
  it('tells a stage of the contract from anything else', () => {
    expect(FEATURE_STAGES.every(isFeatureStage)).toBe(true);
    expect(isFeatureStage('ga')).toBe(false);
    expect(isFeatureStage('PUBLISHED')).toBe(false);
    expect(isFeatureStage('toString')).toBe(false);
    expect(isFeatureStage('')).toBe(false);
    expect(isFeatureStage(undefined)).toBe(false);
    expect(isFeatureStage(3)).toBe(false);
  });
});

describe('FEATURE_STAGE_LABEL_KEYS', () => {
  it('keys every stage', () => {
    expect(Object.keys(FEATURE_STAGE_LABEL_KEYS).sort()).toEqual(
      [...FEATURE_STAGES].sort(),
    );
  });

  it.each(Object.entries({ en, fr }))(
    'labels every stage in %s, with the word the console uses for it',
    (language, locale) => {
      const words = Object.fromEntries(
        FEATURE_STAGES.map((stage) => [
          stage,
          lookup(locale, FEATURE_STAGE_LABEL_KEYS[stage]),
        ]),
      );

      expect(words).toEqual(LABELS[language as keyof typeof LABELS]);
    },
  );
});
