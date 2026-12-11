import type { TFunction } from 'i18next';
import { formatDate, formatNumber } from '@/lib/format-date';
import { dateAtPercentage } from '../../rollout/logic/flag-serving';
import type { CalendarRow, CalendarSource } from './calendar-model';

export const formatCalendarDate = (date: string | number | Date) =>
  formatDate(date, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

/** One formatter for every share in the calendar. */
export const formatRolloutPercentage = (percent: number) =>
  formatNumber(percent / 100, { style: 'percent', maximumFractionDigits: 1 });

export function sourceName(row: CalendarSource, t: TFunction): string {
  return row.position === null
    ? t('Pages.FeatureFlags.Calendar.default')
    : t('Pages.FeatureFlags.Calendar.rule', {
        name: row.name,
        position: row.position,
        count: row.ruleCount,
      });
}

export function disabledSourceText(
  source: CalendarSource,
  t: TFunction,
): string {
  return t(
    source.position === null
      ? 'Pages.FeatureFlags.Calendar.disabledDefault'
      : 'Pages.FeatureFlags.Calendar.disabled',
  );
}

export function standingText(row: CalendarRow, t: TFunction): string {
  const days = t(
    row.state === 'scheduled'
      ? 'Pages.FeatureFlags.Calendar.days.starts'
      : row.state === 'running'
        ? 'Pages.FeatureFlags.Calendar.days.ends'
        : 'Pages.FeatureFlags.Calendar.days.since',
    { count: row.days },
  );
  if (row.disabled) return disabledSourceText(row, t) + ' · ' + days;
  if (row.state === 'scheduled') return days;
  const share = t('Pages.FeatureFlags.Calendar.share', {
    from: row.rollout.start.variant,
    to: row.rollout.end.variant,
    percent: formatRolloutPercentage(row.endShare),
  });
  return share + ' · ' + days;
}

/** The same details describe the focusable bar and appear in its tooltip. */
export function rolloutDetails(row: CalendarRow, t: TFunction): string[] {
  const { start, end } = row.rollout;
  const half = dateAtPercentage(row.rollout, 50);
  const halfwayPercent = formatRolloutPercentage(50);
  const details = [
    standingText(row, t),
    t('Pages.FeatureFlags.Calendar.variants', {
      from: start.variant,
      to: end.variant,
    }),
    t('Pages.FeatureFlags.Calendar.dates', {
      from: formatCalendarDate(start.date),
      to: formatCalendarDate(end.date),
    }),
    half
      ? t('Pages.FeatureFlags.Calendar.halfway', {
          date: formatCalendarDate(half),
          percent: halfwayPercent,
        })
      : t('Pages.FeatureFlags.Calendar.noHalfway', { percent: halfwayPercent }),
    row.position === null
      ? t('Pages.FeatureFlags.Calendar.defaultDetails')
      : t('Pages.FeatureFlags.Calendar.above', { count: row.rulesAbove }),
    t('Pages.FeatureFlags.Calendar.population'),
    t('Pages.FeatureFlags.Calendar.vouchers'),
  ];
  if (row.condition)
    details.push(
      t('Pages.FeatureFlags.Calendar.condition', { condition: row.condition }),
    );
  if (end.percentage < 100)
    details.push(
      t('Pages.FeatureFlags.Calendar.belowFull', {
        percent: formatRolloutPercentage(
          Math.max(0, Math.min(100, end.percentage)),
        ),
        variant: end.variant,
      }),
    );
  if (start.variant === end.variant)
    details.push(t('Pages.FeatureFlags.Calendar.sameVariant'));
  if (start.percentage > end.percentage)
    details.push(t('Pages.FeatureFlags.Calendar.falling'));
  if (Date.parse(end.date) < Date.parse(start.date))
    details.push(t('Pages.FeatureFlags.Calendar.reversed'));
  return details;
}
