import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { DashboardSummary } from '@/api-client';
import { Card, CardContent } from '@/components/ui/card';
import { RetryableProblem, useVouchers } from '@/domains/billing';
import { readFlagEvaluations } from '@/domains/flag-signals';
import { allFeatureFlagsOptions } from '@/lib/api/all-pages-query-options';
import { flagsToReview, liveRollouts } from '../logic/offer-flags';
import { CardLoading } from './card-loading';
import { FlagsToReviewCard } from './flags-to-review-card';
import { RolloutsCard } from './rollouts-card';

/**
 * The flags of the Offer view, to review and rolling out, from the list the flags page
 * reads. The vouchers are waited for, not required: a variant only a voucher serves
 * would read as unused for as long as they are on their way.
 */
export function OfferFlags({
  summary,
  locale,
}: {
  summary: DashboardSummary;
  locale: string;
}) {
  const [now] = useState(() => new Date(Date.now()));
  const flags = useQuery(allFeatureFlagsOptions());
  const vouchers = useVouchers();

  if (flags.isError && !flags.data) {
    return (
      <Card>
        <CardContent>
          <RetryableProblem
            error={flags.error}
            onRetry={() => void flags.refetch()}
          />
        </CardContent>
      </Card>
    );
  }
  if (!flags.data || vouchers.status === 'pending') {
    return (
      <Card>
        <CardContent>
          <CardLoading />
        </CardContent>
      </Card>
    );
  }

  const items = flags.data.items ?? [];

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <FlagsToReviewCard
        readings={flagsToReview(items, {
          evaluationOf: readFlagEvaluations(summary)?.evaluationOf,
          locale,
          now,
          vouchers: vouchers.status === 'ready' ? vouchers.vouchers : [],
        })}
      />
      <RolloutsCard rollouts={liveRollouts(items, now)} />
    </div>
  );
}
