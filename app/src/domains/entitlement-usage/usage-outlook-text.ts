import type { TFunction } from 'i18next';
import { formatDateForLocale } from '@/lib/format-date';
import type { UsageCrossing, UsageOutlook } from './usage-projection';

export type UsageOutlookTextOptions = {
  t: TFunction;
  locale: string;
  unitSingular?: string | null;
  unitPlural?: string | null;
  compact?: boolean;
};

const dateText = (at: string, locale: string, compact = false) =>
  formatDateForLocale(at, locale, {
    day: 'numeric',
    month: compact ? 'short' : 'long',
    timeZone: 'UTC',
  });

function crossingText(
  target: 'grant' | 'ceiling',
  crossing: UsageCrossing,
  { t, locale, compact }: UsageOutlookTextOptions,
): string {
  if (crossing.kind === 'REACHED')
    return t(
      target === 'ceiling'
        ? 'Features.EntitlementUsage.outlook.ceilingReached'
        : 'Features.EntitlementUsage.outlook.reached',
    );
  if (crossing.kind === 'AFTER_RESET')
    return compact
      ? t('Features.EntitlementUsage.outlook.short.afterReset')
      : t(
          target === 'grant'
            ? 'Features.EntitlementUsage.outlook.grantAfterReset'
            : 'Features.EntitlementUsage.outlook.ceilingAfterReset',
        );
  const date = dateText(crossing.at, locale, compact);
  if (compact)
    return t(
      target === 'grant'
        ? 'Features.EntitlementUsage.outlook.short.grantOn'
        : 'Features.EntitlementUsage.outlook.short.ceilingOn',
      { date },
    );
  return t(
    target === 'grant'
      ? 'Features.EntitlementUsage.outlook.grantOn'
      : 'Features.EntitlementUsage.outlook.ceilingOn',
    { date, count: crossing.daysBeforeReset },
  );
}

/** Shared words for a full row and its table-sized form, in the active locale. */
export function formatUsageOutlook(
  outlook: UsageOutlook,
  options: UsageOutlookTextOptions,
): string | null {
  const { t, locale, compact, unitSingular, unitPlural } = options;
  if (outlook.kind === 'none') {
    // Suppress noise from an ended window, too little data or an aggregation without a pace.
    return outlook.reason === 'lifetime' && !compact
      ? t('Features.EntitlementUsage.outlook.lifetime')
      : null;
  }
  if (outlook.kind === 'reached') {
    if (outlook.overBy === 0)
      return t(
        outlook.target === 'ceiling'
          ? 'Features.EntitlementUsage.outlook.ceilingReached'
          : 'Features.EntitlementUsage.outlook.reached',
      );
    const amount = outlook.overBy.toLocaleString(locale);
    const unit =
      unitSingular && unitPlural
        ? outlook.overBy === 1
          ? unitSingular
          : unitPlural
        : '';
    return t(
      outlook.target === 'ceiling'
        ? 'Features.EntitlementUsage.outlook.ceilingOver'
        : 'Features.EntitlementUsage.outlook.over',
      { amount, unit },
    ).trim();
  }
  const text = crossingText(outlook.target, outlook.crossing, options);
  if (compact || !outlook.ceilingAfterGrant) return text;
  const next = outlook.ceilingAfterGrant;
  return (
    text +
    '. ' +
    (next.kind === 'ON'
      ? t('Features.EntitlementUsage.outlook.thenCeilingOn', {
          date: dateText(next.at, locale),
        })
      : t('Features.EntitlementUsage.outlook.thenCeilingAfterReset'))
  );
}
