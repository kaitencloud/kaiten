import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { DashboardRangeWindow } from '@/api-client';
import { SegmentedControl } from '@/components/segmented-control';
import {
  DASHBOARD_SUMMARY_RANGES,
  type DashboardSummaryRange,
  dashboardSummaryQueryOptions,
} from '@/domains/instance-standing';
import { formatDate } from '@/lib/format-date';

const TEXT = 'Pages.FeatureFlags.Attention.period';
function usePeriodDescription(
  range: DashboardSummaryRange,
  window?: DashboardRangeWindow,
) {
  const { t } = useTranslation();
  const cached = useQuery({
    ...dashboardSummaryQueryOptions(range),
    enabled: false,
    select: (summary) => (summary.featureFlags ? summary.range : null),
  }).data;
  const known = window?.range === range ? window : cached;
  if (!known) return t(`${TEXT}.last`, { count: Number.parseInt(range) });
  const date = formatDate(known.auditTrailFrom, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return t(`${TEXT}.${known.auditTrailDays < known.days ? 'short' : 'since'}`, {
    date,
    count: known.auditTrailDays,
  });
}

export function FlagPeriodControl({
  value,
  onChange,
  window,
  busy,
}: {
  value: DashboardSummaryRange;
  onChange: (value: DashboardSummaryRange) => void;
  window?: DashboardRangeWindow;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const descriptions = {
    '7d': usePeriodDescription('7d', window),
    '30d': usePeriodDescription('30d', window),
    '90d': usePeriodDescription('90d', window),
  };
  return (
    <SegmentedControl
      busy={busy}
      label={t(`${TEXT}.label`)}
      onChange={onChange}
      value={value}
      options={DASHBOARD_SUMMARY_RANGES.map((range) => ({
        value: range,
        label: t(`${TEXT}.${range}`),
        description: descriptions[range],
        descriptionTestId: `flag-period-${range}`,
      }))}
    />
  );
}
