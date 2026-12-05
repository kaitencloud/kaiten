import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import { GradientButton } from '@/components/gradient-button';
import { ListEmptyState } from '@/domains/billing';
import { useFilterBuilder } from '@/functionals/filters';
import { FilterTableLayout } from '@/functionals/table';
import { dataModelIcons } from '@/lib/data-model-icons';
import { useFeatureWriteAccess } from '../../hooks/use-feature-write-access';
import {
  createFeatureFilterFields,
  FEATURE_FILTER_IDS,
} from '../../utils/feature-filter-fields';
import { useFeatureStageDialog } from '../stage/use-feature-stage-dialog';
import { FeaturesEmpty } from './features-empty';
import { FeaturesTable } from './features-table';

type FeatureListProps = {
  /** Every Feature of the organization, read whole. */
  features: Feature[];
};

/**
 * The Features of the organization as a list page like the others: a search that matches
 * the name and the slug, the Filter menu for the stage and the tags, the choice of columns,
 * and the table, sorted and paged in the browser. The console holds every Feature, so it
 * filters them itself, and what is typed in the search stays in the memory of the page. An
 * organization with none says where a Feature comes from. A session that may write a Feature
 * is offered the creation of one, at the end of the toolbar and in the empty state, and the
 * actions of a row. The dialog of a change of stage is the list's, not the row's: a filter
 * can hide the row once its Feature moved, and the result the dialog still has to show would
 * go with it.
 */
export function FeatureList({ features }: FeatureListProps) {
  const { t } = useTranslation();
  const fields = useMemo(
    () => createFeatureFilterFields({ features, t }),
    [features, t],
  );
  const controller = useFilterBuilder({
    data: features,
    debounceMs: 200,
    fields,
    pinnedFilterIds: [FEATURE_FILTER_IDS.search],
    // The filters are values, valid for any set of Features: a refetch after a change must
    // not wipe what the search found it with.
    resetOnDataChange: false,
  });
  const FeatureIcon = dataModelIcons.feature;
  const mayCreate = useFeatureWriteAccess().allowed;
  const { dialog, openFor } = useFeatureStageDialog(features);

  if (features.length === 0) {
    return (
      <div className="pt-6">
        <ListEmptyState
          description={t('Pages.Features.List.Empty.description')}
          icon={FeatureIcon}
          testId="features-empty"
          title={t('Pages.Features.List.Empty.title')}
        >
          {mayCreate ? (
            <GradientButton
              label={t('Pages.Features.List.new')}
              to="/catalog/features/new"
            />
          ) : null}
        </ListEmptyState>
      </div>
    );
  }

  return (
    <>
      <FilterTableLayout
        columnChooser="features"
        controller={controller}
        showAdvancedOption
      >
        <FilterTableLayout.Toolbar>
          <FilterTableLayout.ToolbarRow>
            <FilterTableLayout.Search filterId={FEATURE_FILTER_IDS.search} />
            {mayCreate ? (
              <FilterTableLayout.Actions>
                <GradientButton
                  label={t('Pages.Features.List.new')}
                  to="/catalog/features/new"
                />
              </FilterTableLayout.Actions>
            ) : null}
          </FilterTableLayout.ToolbarRow>
          <FilterTableLayout.Filters />
        </FilterTableLayout.Toolbar>
        <FilterTableLayout.Content>
          <FeaturesTable
            emptyMessage={
              <FeaturesEmpty onClearFilters={controller.resetAll} />
            }
            features={controller.filteredData}
            onChangeStage={openFor}
          />
        </FilterTableLayout.Content>
      </FilterTableLayout>
      {dialog}
    </>
  );
}
