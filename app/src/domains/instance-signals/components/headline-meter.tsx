import { useTranslation } from 'react-i18next';
import type { DashboardMeter } from '@/api-client';
import { formatNumber } from '@/lib/format-date';

const quantity = (value: number) =>
  formatNumber(value, { maximumFractionDigits: 2 });

/**
 * The meter that decides an instance's standing, on one line: "Seats: 45 of 50".
 * The standing badge above it carries the word and the colour. The full reading,
 * with the unit and whether the limit is reached, is on hover (`title`) and read
 * out in full to a screen reader.
 */
export function HeadlineMeter({ meter }: { meter: DashboardMeter | null }) {
  const { t } = useTranslation();
  if (!meter) {
    return (
      <span className="text-xs text-muted-foreground">
        {t('Features.InstanceSignals.meter.none')}
      </span>
    );
  }
  const max = meter.maxAllowed ?? meter.granted;
  const reading =
    max === null
      ? t('Features.InstanceSignals.meter.unlimited', {
          used: quantity(meter.used),
        })
      : t('Features.InstanceSignals.meter.of', {
          max: quantity(max),
          used: quantity(meter.used),
        });
  const line = t('Features.InstanceSignals.meter.line', {
    name: meter.entitlementName,
    reading,
  });
  const state = meter.limitReached
    ? t('Features.InstanceSignals.meter.limit')
    : meter.aboveWarning
      ? t('Features.InstanceSignals.meter.warning')
      : null;
  const unit = meter.unit ? ` ${meter.unit}` : '';
  const full = `${line}${unit}${state ? ` (${state})` : ''}`;

  return (
    <span
      className="block max-w-44 truncate text-xs text-muted-foreground tabular-nums"
      data-meter={meter.entitlementSlug}
      title={full}
    >
      {line}
      <span className="sr-only">{`${unit}${state ? ` (${state})` : ''}`}</span>
    </span>
  );
}
