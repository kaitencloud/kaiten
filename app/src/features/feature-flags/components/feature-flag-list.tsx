import { CalendarDays, List, Table2 } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureFlag } from '@/api-client';
import { GradientButton } from '@/components/gradient-button';
import { ViewSwitch } from '@/components/view-switch';
import {
  type FilterFieldDefinition,
  FilterToolbarQuickAccessFilters,
  useFilterBuilder,
} from '@/functionals/filters';
import { FilterTableLayout } from '@/functionals/table';
import { FeatureFlagCard } from './feature-flag-card';
import { FeatureFlagsTable } from './feature-flag-table';
import type { RolloutState } from '../rollout/logic/flag-serving';
import { CalendarCounts } from './rollout-calendar/calendar-counts';
import { RolloutCalendarView } from './rollout-calendar/rollout-calendar-view';
import { useRolloutCalendar } from './rollout-calendar/use-rollout-calendar';

type FeatureFlagListProps = {
  featureFlags: FeatureFlag[];
  viewMode: FeatureFlagViewMode;
  onViewModeChange: (nextView: FeatureFlagViewMode) => void;
  rolloutState?: RolloutState;
  onRolloutStateChange?: (state: RolloutState | undefined) => void;
  now?: Date;
};

type FeatureFlagViewMode = 'table' | 'list' | 'calendar';

export function FeatureFlagList({
  featureFlags,
  viewMode,
  onViewModeChange,
  rolloutState,
  onRolloutStateChange,
  now,
}: FeatureFlagListProps) {
  const { t } = useTranslation();
  const calendar = useRolloutCalendar(featureFlags, now);

  const typeOptions = useMemo(() => {
    const uniqueTypes = [...new Set(featureFlags.map((flag) => flag.type))];
    return uniqueTypes.sort().map((type) => ({
      label: type,
      value: type,
    }));
  }, [featureFlags]);

  const filterFields = useMemo<FilterFieldDefinition<FeatureFlag>[]>(() => {
    return [
      {
        id: 'name',
        label: t('Pages.FeatureFlags.Table.Columns.name', 'Name'),
        type: 'text',
        accessor: (flag) => flag.name,
        placeholder: t('Pages.FeatureFlags.Table.Columns.name', 'Name'),
      },
      {
        id: 'type',
        label: t('Pages.FeatureFlags.Table.Columns.type', 'Type'),
        type: 'enum',
        accessor: (flag) => flag.type,
        options: typeOptions,
        quickAccess: true,
      },
      {
        id: 'enabled',
        label: t('Pages.FeatureFlags.Table.Columns.enabled', 'Status'),
        type: 'boolean',
        accessor: (flag) => flag.enabled,
        quickAccess: true,
      },
    ];
  }, [t, typeOptions]);

  const filterController = useFilterBuilder({
    data: featureFlags,
    fields: filterFields,
    pinnedFilterIds: ['name'],
    debounceMs: 200,
    resetOnDataChange: true,
  });
  const filteredData = filterController.filteredData;
  const emptyText =
    featureFlags.length > 0
      ? t('Common.noResults')
      : t('Pages.FeatureFlags.Card.empty');

  return (
    <FilterTableLayout controller={filterController}>
      <FilterTableLayout.Toolbar className="shrink-0">
        <FilterTableLayout.ToolbarRow>
          <FilterTableLayout.Search
            filterId="name"
            inputClassName="w-full sm:w-[300px]"
          >
            <FilterToolbarQuickAccessFilters className="sm:shrink-0" />
          </FilterTableLayout.Search>
          <FilterTableLayout.Actions className="flex-wrap gap-2 md:flex-nowrap">
            <ViewSwitch
              label={t('Pages.FeatureFlags.Views.label')}
              onChange={onViewModeChange}
              value={viewMode}
              views={[
                {
                  icon: Table2,
                  id: 'table',
                  label: t('Common.table', 'Table'),
                },
                { icon: List, id: 'list', label: t('Common.list', 'List') },
                {
                  icon: CalendarDays,
                  id: 'calendar',
                  label: t('Pages.FeatureFlags.Calendar.view'),
                },
              ]}
            />
            <GradientButton
              to="/feature-flags/new"
              label={t('Pages.FeatureFlags.Mutation.titleNew')}
            />
          </FilterTableLayout.Actions>
        </FilterTableLayout.ToolbarRow>
        <FilterTableLayout.Filters />
      </FilterTableLayout.Toolbar>

      {viewMode === 'calendar' ? (
        <FilterTableLayout.Controls>
          <CalendarCounts
            counts={calendar.counts}
            active={rolloutState}
            onChange={onRolloutStateChange}
          />
        </FilterTableLayout.Controls>
      ) : null}

      <FilterTableLayout.Content
        className={viewMode === 'table' ? undefined : 'overflow-auto pr-1'}
      >
        {viewMode === 'table' ? (
          <FeatureFlagsTable featureFlags={filteredData} className="h-full" />
        ) : viewMode === 'calendar' ? (
          <RolloutCalendarView
            calendar={calendar}
            visibleFlags={filteredData}
            state={rolloutState}
          />
        ) : (
          <div className="space-y-4">
            {filteredData.length === 0 ? (
              <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                {emptyText}
              </div>
            ) : (
              filteredData.map((flag) => (
                <FeatureFlagCard key={flag.id} flag={flag} />
              ))
            )}
          </div>
        )}
      </FilterTableLayout.Content>
    </FilterTableLayout>
  );
}
