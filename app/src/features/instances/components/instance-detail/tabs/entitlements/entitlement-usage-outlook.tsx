import { useTranslation } from 'react-i18next';
import {
  formatUsageOutlook,
  getUsageOutlook,
  isPeriodicEntitlement,
  warningBoundary,
} from '@/domains/entitlement-usage';
import { isCombinedRow } from '../../../../utils/combined-usage';
import type { InstanceEntitlementRow } from '../../../../utils/instance-detail-entitlements.types';

/** A combined total, highest resource counter or AI pool cannot use this row's pace. */
export function getEntitlementUsageReading(
  row: InstanceEntitlementRow,
  now: number,
) {
  if (
    isCombinedRow(row) ||
    row.resources ||
    row.catalogueEntitlementType === 'NUMBER_AI_CREDIT'
  )
    return null;
  const outlook = getUsageOutlook({
    used: row.value,
    limit: row.threshold,
    limitCapExceededOveragePercent: row.limitCapExceededOveragePercent,
    aggregationMethod: row.aggregationMethod,
    windowStart: row.currentPeriodStart,
    windowEnd: row.currentPeriodEnd,
    now,
  });
  const ended =
    outlook.kind === 'none' &&
    ['window-ended', 'invalid-window'].includes(outlook.reason);
  const warning = ended
    ? null
    : warningBoundary(row.threshold, row.warningThresholdPercent);
  return {
    outlook,
    warningPercent:
      warning === null || warning <= 0
        ? undefined
        : (row.warningThresholdPercent ?? undefined),
  };
}

export function EntitlementUsageOutlook({
  row,
  now,
  locale,
  compact = false,
}: {
  row: InstanceEntitlementRow;
  now: number;
  locale: string;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const reading = getEntitlementUsageReading(row, now);
  if (!reading) return null;
  const text =
    compact && !isPeriodicEntitlement(row)
      ? null
      : formatUsageOutlook(reading.outlook, {
          t,
          locale,
          compact,
          unitSingular: row.unitSingular,
          unitPlural: row.unitPlural,
        });
  if (!text && reading.warningPercent === undefined) return null;
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      {reading.warningPercent !== undefined ? (
        <span className={compact ? 'sr-only' : 'flex items-center gap-1.5'}>
          {compact ? null : (
            <span
              aria-hidden="true"
              className="h-3 border-l border-dashed border-foreground"
            />
          )}
          {t('Features.EntitlementUsage.warning', {
            percent: reading.warningPercent.toLocaleString(locale),
          })}
        </span>
      ) : null}
      {text ? <p data-testid="usage-outlook">{text}</p> : null}
    </div>
  );
}
