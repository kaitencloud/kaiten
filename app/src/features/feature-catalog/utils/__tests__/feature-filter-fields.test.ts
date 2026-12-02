import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vite-plus/test';
import type { Feature } from '@/api-client';
import {
  applyFilterModel,
  FILTER_MULTI_SELECT_SEPARATOR,
  type FilterModel,
} from '@/functionals/filters';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import {
  createFeatureFilterFields,
  FEATURE_FILTER_IDS,
  featureSearchTokens,
  featureTagOptions,
} from '../feature-filter-fields';

// The words of the filters are the keys: no language is under test here.
const t = ((key: string) => key) as unknown as TFunction;

const FEATURES: Feature[] = [
  buildFeature({
    name: 'Single sign-on',
    slug: 'single-sign-on',
    stage: 'BETA',
    tags: ['enterprise', 'security'],
  }),
  buildFeature({
    name: 'Audit log',
    slug: 'audit-log',
    stage: 'GA',
    tags: ['compliance', 'security'],
  }),
  buildFeature({
    name: 'CSV export',
    slug: 'csv-export',
    stage: 'GA',
    tags: ['export', 'reporting'],
  }),
  buildFeature({ name: 'Dark mode', slug: 'dark-mode', stage: 'PLANNED' }),
  buildFeature({
    name: 'Slack digest',
    slug: 'slack-digest',
    stage: 'ARCHIVED',
    tags: ['reporting', 'slack'],
  }),
];

const fieldsOf = (features: Feature[]) =>
  createFeatureFilterFields({ features, t });

const SEPARATOR = FILTER_MULTI_SELECT_SEPARATOR;
const selection = (...values: string[]) => values.join(SEPARATOR);

/** A filter model with the normal filters of the Filter menu set, or an advanced rule. */
const normal = (values: Record<string, string>): FilterModel => ({
  advanced: { combinator: 'and', rules: [] },
  normal: { activeFilterIds: Object.keys(values), values },
});

const advanced = (
  rules: FilterModel['advanced']['rules'],
): FilterModel => ({
  advanced: { combinator: 'and', rules },
  normal: { activeFilterIds: [], values: {} },
});

const namesOf = (features: Feature[]) => features.map((feature) => feature.name);

describe('featureSearchTokens', () => {
  it('is the name and the slug', () => {
    expect(featureSearchTokens(FEATURES[0] as Feature)).toEqual([
      'Single sign-on',
      'single-sign-on',
    ]);
  });
});

describe('featureTagOptions', () => {
  it('offers the tags of the Features read, each once, in alphabetical order', () => {
    expect(featureTagOptions(FEATURES).map((option) => option.value)).toEqual([
      'compliance',
      'enterprise',
      'export',
      'reporting',
      'security',
      'slack',
    ]);
  });

  it('offers none when no Feature carries a tag', () => {
    expect(featureTagOptions([FEATURES[3] as Feature])).toEqual([]);
    expect(featureTagOptions([])).toEqual([]);
  });
});

describe('createFeatureFilterFields', () => {
  it('has the search, the stage and the tags, the stages in the order of the lifecycle', () => {
    const fields = fieldsOf(FEATURES);

    expect(fields.map((field) => field.id)).toEqual([
      FEATURE_FILTER_IDS.search,
      FEATURE_FILTER_IDS.stage,
      FEATURE_FILTER_IDS.tags,
    ]);
    expect(fields.map((field) => field.type)).toEqual([
      'text',
      'enum_list',
      'enum_list',
    ]);
    expect(fields[1]?.options?.map((option) => option.value)).toEqual([
      'PLANNED',
      'ALPHA',
      'BETA',
      'GA',
      'DEPRECATED',
      'ARCHIVED',
    ]);
    expect(fields[1]?.options?.map((option) => option.label)).toEqual([
      'Features.FeatureCatalog.stage.PLANNED',
      'Features.FeatureCatalog.stage.ALPHA',
      'Features.FeatureCatalog.stage.BETA',
      'Features.FeatureCatalog.stage.GA',
      'Features.FeatureCatalog.stage.DEPRECATED',
      'Features.FeatureCatalog.stage.ARCHIVED',
    ]);
  });

  it('leaves the tags out when there is none to pick', () => {
    expect(fieldsOf([FEATURES[3] as Feature]).map((field) => field.id)).toEqual([
      FEATURE_FILTER_IDS.search,
      FEATURE_FILTER_IDS.stage,
    ]);
  });

  describe('as the list applies them', () => {
    const apply = (model: FilterModel) =>
      namesOf(applyFilterModel(FEATURES, fieldsOf(FEATURES), model));

    it('searches the name and the slug, in part and in any case', () => {
      expect(apply(normal({ query: 'SIGN' }))).toEqual(['Single sign-on']);
      expect(apply(normal({ query: 'slack-dig' }))).toEqual(['Slack digest']);
      expect(apply(normal({ query: 'xpo' }))).toEqual(['CSV export']);
      expect(apply(normal({ query: 'nothing like this' }))).toEqual([]);
    });

    it('keeps the Features at any of the stages picked', () => {
      expect(apply(normal({ stage: selection('GA') }))).toEqual([
        'Audit log',
        'CSV export',
      ]);
      expect(apply(normal({ stage: selection('GA', 'ARCHIVED') }))).toEqual([
        'Audit log',
        'CSV export',
        'Slack digest',
      ]);
      expect(apply(normal({ stage: selection('ALPHA') }))).toEqual([]);
    });

    it('keeps the Features that carry any of the tags picked: the Filter menu says "any of"', () => {
      expect(apply(normal({ tags: selection('security') }))).toEqual([
        'Single sign-on',
        'Audit log',
      ]);
      expect(apply(normal({ tags: selection('export', 'slack') }))).toEqual([
        'CSV export',
        'Slack digest',
      ]);
      // A Feature with no tag carries none of them.
      expect(apply(normal({ tags: selection('security', 'slack') }))).not.toContain(
        'Dark mode',
      );
    });

    it('keeps the Features that carry every tag picked when a rule says "contains all of"', () => {
      const all = (...tags: string[]) =>
        apply(
          advanced([
            {
              fieldId: FEATURE_FILTER_IDS.tags,
              id: 'rule-1',
              operator: 'contains_all',
              value: selection(...tags),
            },
          ]),
        );

      expect(all('security')).toEqual(['Single sign-on', 'Audit log']);
      expect(all('security', 'enterprise')).toEqual(['Single sign-on']);
      expect(all('reporting', 'slack')).toEqual(['Slack digest']);
      expect(all('export', 'slack')).toEqual([]);
    });

    it('keeps the Features that carry any of the tags when a rule says "contains any of"', () => {
      expect(
        apply(
          advanced([
            {
              fieldId: FEATURE_FILTER_IDS.tags,
              id: 'rule-1',
              operator: 'contains_any',
              value: selection('export', 'slack'),
            },
          ]),
        ),
      ).toEqual(['CSV export', 'Slack digest']);
    });

    it('narrows by all of them at once', () => {
      expect(
        apply(
          normal({
            stage: selection('GA', 'ARCHIVED'),
            tags: selection('reporting'),
          }),
        ),
      ).toEqual(['CSV export', 'Slack digest']);
      expect(
        apply(normal({ query: 'log', stage: selection('GA') })),
      ).toEqual(['Audit log']);
    });
  });
});
