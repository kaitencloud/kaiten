import { CalendarDays, List, Table2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureFlag, Voucher } from '@/api-client';
import { GradientButton } from '@/components/gradient-button';
import { ViewSwitch } from '@/components/view-switch';
import { useVouchers } from '@/domains/billing';
import {
  type DashboardSummaryRange,
  useDashboardSummaryAccess,
} from '@/domains/instance-standing';
import {
  type FilterFieldDefinition,
  FilterToolbarQuickAccessFilters,
  useFilterBuilder,
} from '@/functionals/filters';
import { FilterTableLayout } from '@/functionals/table';
import { useFlagEvaluations } from '../hooks/use-flag-evaluations';
import {
  compareAttention,
  type FlagReading,
  readFlag,
  SIGNAL_FILTERS,
  SIGNAL_PREDICATES,
  type SignalFilter,
} from '../logic/flag-signals';
import { FeatureFlagCard } from './feature-flag-card';
import { FeatureFlagsTable } from './feature-flag-table';
import type { RolloutState } from '../rollout/logic/flag-serving';
import { CalendarCounts } from './rollout-calendar/calendar-counts';
import { RolloutCalendarView } from './rollout-calendar/rollout-calendar-view';
import { rolloutCalendar } from './rollout-calendar/calendar-model';
import { FeatureFlagStatsCards } from './feature-flag-stats-cards';
import { FlagPeriodControl } from './flag-period-control';

const NO_VOUCHERS: Voucher[] = [];
type FeatureFlagViewMode = 'table' | 'list' | 'calendar';
type FeatureFlagListProps = {
  featureFlags: FeatureFlag[];
  viewMode: FeatureFlagViewMode;
  onViewModeChange: (nextView: FeatureFlagViewMode) => void;
  rolloutState?: RolloutState;
  onRolloutStateChange?: (state: RolloutState | undefined) => void;
  range: DashboardSummaryRange;
  onRangeChange: (range: DashboardSummaryRange) => void;
  signal?: SignalFilter;
  onSignalChange: (signal: SignalFilter | undefined) => void;
  now?: Date;
};

export function FeatureFlagList({
  featureFlags,
  viewMode,
  onViewModeChange,
  rolloutState,
  onRolloutStateChange,
  range,
  onRangeChange,
  signal,
  onSignalChange,
  now,
}: FeatureFlagListProps) {
  const { t, i18n } = useTranslation();
  const [mountedAt] = useState(() => now ?? new Date());
  const instant = now ?? mountedAt;
  const calendar = useMemo(
    () => rolloutCalendar(featureFlags, instant),
    [featureFlags, instant],
  );
  const readListData = viewMode !== 'calendar';
  const evaluations = useFlagEvaluations(range, { enabled: readListData });
  const vouchers = useVouchers({ enabled: readListData });
  const summaryAccess = useDashboardSummaryAccess();
  const evaluationOf =
    evaluations.status === 'ready' ? evaluations.evaluationOf : undefined;
  const knownVouchers =
    vouchers.status === 'ready' ? vouchers.vouchers : NO_VOUCHERS;
  const rows = useMemo(
    () =>
      featureFlags
        .map((flag) =>
          readFlag({
            flag,
            now: instant,
            evaluation: evaluationOf?.(flag.slug ?? ''),
            vouchers: knownVouchers,
          }),
        )
        .sort((a, b) => compareAttention(a, b, i18n.language)),
    [featureFlags, instant, evaluationOf, knownVouchers, i18n.language],
  );
  const keys = SIGNAL_FILTERS.filter(
    (key) =>
      (key !== 'never-evaluated' || evaluations.status === 'ready') &&
      (key !== 'voucher' || vouchers.status === 'ready'),
  );
  const active = signal && keys.includes(signal) ? signal : undefined;
  const typeOptions = useMemo(
    () =>
      [...new Set(featureFlags.map((flag) => flag.type))]
        .sort()
        .map((type) => ({
          label: t(`Pages.FeatureFlags.Types.${type}`),
          value: type,
        })),
    [featureFlags, t],
  );
  const fields = useMemo<FilterFieldDefinition<FlagReading>[]>(
    () => [
      {
        id: 'name',
        label: t('Pages.FeatureFlags.Table.Columns.name'),
        type: 'text',
        accessor: (row) => row.flag.name,
        placeholder: t('Pages.FeatureFlags.Table.Columns.name'),
      },
      {
        id: 'type',
        label: t('Pages.FeatureFlags.Table.Columns.type'),
        type: 'enum',
        accessor: (row) => row.flag.type,
        options: typeOptions,
        quickAccess: true,
      },
      {
        id: 'enabled',
        label: t('Pages.FeatureFlags.Table.Columns.enabled'),
        type: 'boolean',
        accessor: (row) => row.flag.enabled,
        quickAccess: true,
      },
    ],
    [t, typeOptions],
  );
  const controller = useFilterBuilder({
    data: rows,
    fields,
    pinnedFilterIds: ['name'],
    debounceMs: 200,
    resetOnDataChange: false,
  });
  const filtered = active
    ? controller.filteredData.filter(SIGNAL_PREDICATES[active])
    : controller.filteredData;
  const renderCard = (row: FlagReading) => (
    <FeatureFlagCard
      key={row.flag.id}
      flag={row.flag}
      reading={row}
      now={instant}
      vouchers={vouchers.status === 'ready' ? vouchers.vouchers : undefined}
    />
  );
  const period =
    readListData && summaryAccess.allowed ? (
      <FlagPeriodControl
        value={range}
        onChange={onRangeChange}
        window={evaluations.status === 'ready' ? evaluations.window : undefined}
        busy={
          evaluations.status === 'pending' ||
          (evaluations.status === 'ready' && evaluations.isRefreshing)
        }
      />
    ) : undefined;
  const empty = featureFlags.length
    ? t('Common.noResults')
    : t('Pages.FeatureFlags.Card.empty');

  return (
    <FilterTableLayout
      columnChooser={viewMode === 'calendar' ? undefined : 'feature-flags'}
      controller={controller}
    >
      <FilterTableLayout.Toolbar className="shrink-0">
        <FilterTableLayout.ToolbarRow className="md:items-center">
          <FilterTableLayout.Search
            filterId="name"
            inputClassName="w-full min-w-0 sm:w-auto sm:min-w-[64px] sm:max-w-[300px] sm:flex-[1_1_64px]"
            trailing={
              period ? <div className="sm:shrink-0">{period}</div> : undefined
            }
          >
            <FilterToolbarQuickAccessFilters className="sm:shrink-0" />
          </FilterTableLayout.Search>
          <FilterTableLayout.Actions className="flex-wrap gap-2 md:flex-nowrap">
            <ViewSwitch
              label={t('Pages.FeatureFlags.Views.label')}
              onChange={onViewModeChange}
              value={viewMode}
              views={[
                { icon: Table2, id: 'table', label: t('Common.table') },
                { icon: List, id: 'list', label: t('Common.list') },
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
      <FilterTableLayout.Controls>
        {viewMode === 'calendar' ? (
          <CalendarCounts
            counts={calendar.counts}
            active={rolloutState}
            onChange={onRolloutStateChange}
          />
        ) : (
          <FeatureFlagStatsCards
            rows={rows}
            keys={keys}
            active={active}
            onChange={onSignalChange}
          />
        )}
      </FilterTableLayout.Controls>
      <FilterTableLayout.Content
        className={viewMode === 'table' ? undefined : 'overflow-auto pr-1'}
      >
        {viewMode === 'calendar' ? (
          <RolloutCalendarView
            calendar={calendar}
            visibleFlags={controller.filteredData.map((row) => row.flag)}
            state={rolloutState}
          />
        ) : (
          <FeatureFlagsTable
            rows={filtered}
            now={instant}
            evaluationsAvailable={evaluations.status === 'ready'}
            className={viewMode === 'table' ? 'h-full' : 'hidden'}
          />
        )}
        {viewMode === 'list' ? (
          <div className="space-y-4">
            {filtered.length ? (
              filtered.map(renderCard)
            ) : (
              <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                {empty}
              </div>
            )}
          </div>
        ) : null}
      </FilterTableLayout.Content>
    </FilterTableLayout>
  );
}
