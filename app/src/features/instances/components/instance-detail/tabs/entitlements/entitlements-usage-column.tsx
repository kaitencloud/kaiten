import { CheckCircle, XCircle } from 'lucide-react';
import type { useTranslation } from 'react-i18next';
import { UsageMeter } from '@/domains/entitlement-usage';
import type { ColumnDef } from '@/functionals/table';
import type { InstanceEntitlementRow } from '../../../../utils/instance-detail-entitlements.types';
import {
  EntitlementUsageOutlook,
  getEntitlementUsageReading,
} from './entitlement-usage-outlook';
import { EntitlementResourcesSummary } from './entitlement-resources-summary';
type TranslateFn = ReturnType<typeof useTranslation>['t'];
type EntitlementColumn = ColumnDef<InstanceEntitlementRow>;

export function buildUsageColumn(
  t: TranslateFn,
  locale: string,
  now: number,
  resources?: { instanceSlug: string },
): EntitlementColumn {
  return {
    accessorKey: 'value',
    header: t(
      'Pages.Customers.Instances.Detail.entitlements.table.headers.usage',
    ),
    // A figure column, so flush right: the meters share one width and line up
    // whatever the length of the number beside them.
    meta: { cellClassName: 'text-right', headerClassName: 'text-right' },
    cell: ({ row }) => {
      if (row.original.entitlementType === 'BOOLEAN') {
        return row.original.enabled ? (
          <CheckCircle
            role="img"
            aria-label={t('Pages.EntitlementExceptions.enabled')}
            className="ml-auto size-4 text-success-subtle-foreground"
          />
        ) : (
          <XCircle
            role="img"
            aria-label={t('Pages.EntitlementExceptions.disabled')}
            className="ml-auto size-4 text-muted-foreground"
          />
        );
      }

      if (row.original.entitlementType === 'CONFIG') {
        return <span className="text-sm text-muted-foreground">-</span>;
      }

      return (
        <div className="flex flex-col items-end gap-1">
          <div className="flex items-center justify-end gap-2">
            <span className="text-sm font-medium tabular-nums">
              {row.original.value.toLocaleString(locale)}
            </span>
            <UsageMeter
              className="w-16"
              limitCapExceededOveragePercent={
                row.original.limitCapExceededOveragePercent
              }
              size="sm"
              threshold={row.original.threshold}
              value={row.original.value}
              warningThresholdPercent={
                getEntitlementUsageReading(row.original, now)?.warningPercent
              }
            />
          </div>
          <EntitlementUsageOutlook
            row={row.original}
            now={now}
            locale={locale}
            compact
          />
          {/* The figure of an entitlement that counts per resource is its highest counter. */}
          <EntitlementResourcesSummary linkTo={resources} row={row.original} />
        </div>
      );
    },
  };
}
