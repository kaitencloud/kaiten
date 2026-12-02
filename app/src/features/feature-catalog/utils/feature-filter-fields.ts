import type { TFunction } from 'i18next';
import type { Feature } from '@/api-client';
import {
  FEATURE_STAGE_LABEL_KEYS,
  FEATURE_STAGES,
} from '@/domains/feature-catalog';
import type {
  FilterFieldDefinition,
  FilterOption,
} from '@/functionals/filters';
import { featureTagList, featureTags } from './feature-list';

/** The ids of the filters of the list: the search is pinned, the others are picked from the Filter menu. */
export const FEATURE_FILTER_IDS = {
  search: 'query',
  stage: 'stage',
  tags: 'tags',
} as const;

/**
 * What the search of the list matches: the name of a Feature and its slug. A part of
 * either is enough, in any case. The search runs in the browser on the list the page
 * holds, so what is typed in it is never sent anywhere.
 */
export const featureSearchTokens = (feature: Feature): string[] => [
  feature.name,
  feature.slug,
];

/** The tags of the Features read, each once and in alphabetical order: what the tag filter offers. */
export function featureTagOptions(
  features: readonly Feature[],
): FilterOption[] {
  return featureTagList(features).map((tag) => ({ label: tag, value: tag }));
}

/**
 * The fields of the list: the search, then the stage a Feature is at, any of the stages
 * picked, and its tags, among those the Features read carry. A Feature matches the tags of
 * the Filter menu when it carries any of them; the advanced rules also offer "contains all
 * of". With no Feature carrying a tag there is nothing to pick, so the field is left out.
 */
export function createFeatureFilterFields({
  features,
  t,
}: {
  features: readonly Feature[];
  t: TFunction;
}): FilterFieldDefinition<Feature>[] {
  const tagOptions = featureTagOptions(features);
  const fields: FilterFieldDefinition<Feature>[] = [
    {
      accessor: featureSearchTokens,
      id: FEATURE_FILTER_IDS.search,
      label: t('Pages.Features.List.Filters.search'),
      placeholder: t('Pages.Features.List.Filters.searchPlaceholder'),
      type: 'text',
    },
    {
      accessor: (feature) => feature.stage ?? '',
      id: FEATURE_FILTER_IDS.stage,
      label: t('Pages.Features.List.Filters.stage'),
      options: FEATURE_STAGES.map((stage) => ({
        label: t(FEATURE_STAGE_LABEL_KEYS[stage]),
        value: stage,
      })),
      type: 'enum_list',
    },
  ];

  if (tagOptions.length > 0) {
    fields.push({
      accessor: featureTags,
      id: FEATURE_FILTER_IDS.tags,
      label: t('Pages.Features.List.Filters.tags'),
      options: tagOptions,
      searchable: true,
      type: 'enum_list',
    });
  }

  return fields;
}
