import { useTranslation } from 'react-i18next';
import { isCombinedEntitlement } from '@/domains/entitlement-usage';
import { useEntitlementDetailContext } from './entitlement-detail-context';
import { EntitlementDetailFeaturesCard } from './entitlement-detail-features-card';
import { EntitlementDetailGeneralCard } from './entitlement-detail-general-card';
import { EntitlementDetailLicensesCard } from './entitlement-detail-licenses-card';
import { EntitlementDetailSourcesCard } from './entitlement-detail-sources-card';
import type { EntitlementAuditFields } from './entitlement-detail-overview.types';

export function EntitlementDetailOverviewTab() {
  const { i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'en-US';
  const {
    entitlement,
    isLoading,
    isUsageLoading,
    licenseAggregates,
    linkedLicenseMappings,
  } = useEntitlementDetailContext();
  const entitlementAudit = entitlement as EntitlementAuditFields;

  return (
    // The stats strip above already carries every count: the second column
    // lists the licenses behind them rather than repeating the numbers.
    <div className="grid items-start gap-4 xl:grid-cols-3">
      <EntitlementDetailGeneralCard
        entitlement={entitlement}
        entitlementAudit={entitlementAudit}
        locale={locale}
      />
      {/* Two short cards stack in the third column, beside the long one. */}
      <div className="grid gap-4">
        <EntitlementDetailLicensesCard
          combined={isCombinedEntitlement(entitlement)}
          isLoading={isLoading}
          isUsageLoading={isUsageLoading}
          licenseAggregates={licenseAggregates}
          linkedLicenseMappings={linkedLicenseMappings}
          locale={locale}
        />
        <EntitlementDetailFeaturesCard
          combined={isCombinedEntitlement(entitlement)}
          entitlement={entitlement}
        />
      </div>
      {isCombinedEntitlement(entitlement) ? (
        <EntitlementDetailSourcesCard entitlement={entitlement} />
      ) : null}
    </div>
  );
}

export const EntitlementDetailOverview = EntitlementDetailOverviewTab;
