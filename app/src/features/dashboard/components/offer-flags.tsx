import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { DashboardSummary } from '@/api-client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  RetryableProblem,
  useBillingCapabilities,
  useVouchers,
} from '@/domains/billing';
import { readFlagEvaluations } from '@/domains/flag-signals';
import { allFeatureFlagsOptions } from '@/lib/api/all-pages-query-options';
import { flagsToReview, liveRollouts } from '../logic/offer-flags';
import { CardLoading } from './card-loading';
import { FlagsToReviewCard } from './flags-to-review-card';
import { RolloutsCard } from './rollouts-card';

/** The vouchers, none where billing is off, null where they could not be read. */
function useKnownVouchers() {
  const reading = useVouchers();
  const { unavailableReason } = useBillingCapabilities();
  const billingIsOff =
    unavailableReason === 'DEPLOYMENT_DISABLED' ||
    unavailableReason === 'NOT_ENTITLED';

  return {
    isPending: reading.status === 'pending',
    vouchers:
      reading.status === 'ready' ? reading.vouchers : billingIsOff ? [] : null,
  };
}

/**
 * The flags of the Offer view, to review and rolling out, from the list the flags page
 * reads, at the instant of the summary. It waits for the vouchers: a variant only a
 * voucher serves would read as unused for as long as they are on their way.
 */
export function OfferFlags({
  summary,
  locale,
}: {
  summary: DashboardSummary;
  locale: string;
}) {
  const { t } = useTranslation();
  const flags = useQuery(allFeatureFlagsOptions());
  const { isPending, vouchers } = useKnownVouchers();

  if (!flags.data || isPending) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('Pages.Dashboard.flags.viewAll')}</CardTitle>
        </CardHeader>
        <CardContent>
          {flags.isError ? (
            <RetryableProblem
              error={flags.error}
              onRetry={() => void flags.refetch()}
            />
          ) : (
            <CardLoading />
          )}
        </CardContent>
      </Card>
    );
  }

  const items = flags.data.items ?? [];
  const now = new Date(summary.asOf);

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <FlagsToReviewCard
        hasFlags={items.length > 0}
        readings={flagsToReview(items, {
          evaluationOf: readFlagEvaluations(summary)?.evaluationOf,
          locale,
          now,
          vouchers,
        })}
      />
      <RolloutsCard rollouts={liveRollouts(items, now)} />
    </div>
  );
}
