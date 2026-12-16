import type { UseQueryResult } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { BillingHealth, DashboardSummary } from '@/api-client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { RetryableProblem } from '@/domains/billing';
import { formatTimeOfDay } from '@/lib/feed-time';
import { type AttentionLine, billingQuietChecks } from '../logic/attention';
import { AttentionCard } from './attention-card';
import { BillingCard } from './billing-card';
import { InvoicesToHandleCard } from './invoices-to-handle-card';
import { RecentChangesCard } from './recent-changes-card';
import { TrialsCard } from './trials-card';

type BillingViewProps = {
  summary: DashboardSummary;
  locale: string;
  health: UseQueryResult<BillingHealth, unknown>;
  /** The lines of the health, empty until it is read. */
  lines: AttentionLine[];
};

/**
 * The money: what is late or stuck, the invoices someone has to act on, what was
 * composed this month and the trials about to end. What needs attention is the
 * health of billing, so the card waits for it and never says "all clear" without it.
 */
export function BillingView({
  summary,
  locale,
  health,
  lines,
}: BillingViewProps) {
  const { t } = useTranslation();

  return (
    <div className="space-y-4">
      {health.data ? (
        <AttentionCard
          description={t('Pages.Dashboard.attention.billingDescription')}
          lines={lines}
          checked={billingQuietChecks(health.data, t)}
          checkedAt={formatTimeOfDay(
            new Date(health.dataUpdatedAt).toISOString(),
            locale,
          )}
        />
      ) : (
        <Card data-testid="dashboard-attention">
          <CardHeader>
            <CardTitle>{t('Pages.Dashboard.attention.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            {health.isError ? (
              <RetryableProblem
                error={health.error}
                onRetry={() => void health.refetch()}
              />
            ) : (
              <Skeleton className="h-12 w-full" aria-busy />
            )}
          </CardContent>
        </Card>
      )}
      <InvoicesToHandleCard locale={locale} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {summary.billing ? <BillingCard billing={summary.billing} /> : null}
        <TrialsCard instances={summary.usageReports.byInstance} />
      </div>
      <RecentChangesCard view="billing" locale={locale} />
    </div>
  );
}
