import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { DashboardRangeWindow, DashboardSummary } from '@/api-client';
import {
  dashboardSummaryQueryOptions,
  type DashboardSummaryRange,
  useDashboardSummaryAccess,
} from '@/domains/instance-standing';

export type FlagEvaluation = { count: number; since: string; ratio: number };
export type FlagEvaluations =
  | { status: 'pending' }
  | { status: 'unavailable' }
  | {
      status: 'ready';
      isRefreshing: boolean;
      window: DashboardRangeWindow;
      evaluationOf: (slug: string) => FlagEvaluation | undefined;
    };

function readFlagEvaluations(summary: DashboardSummary) {
  if (!summary?.featureFlags) return null;
  const counts = summary.featureFlags.perFlag;
  const busiest = Math.max(0, ...counts.map((flag) => flag.evaluations));
  const evaluations = new Map(
    counts.map((flag) => [
      flag.slug,
      {
        count: flag.evaluations,
        since: summary.range.auditTrailFrom,
        ratio: busiest > 0 ? flag.evaluations / busiest : 0,
      },
    ]),
  );
  return {
    window: summary.range,
    evaluationOf: (slug: string) => evaluations.get(slug),
  };
}

/** Shared summary cache, optional figures; old period stays while the next is pending. */
export function useFlagEvaluations(
  range: DashboardSummaryRange = '30d',
  { enabled = true }: { enabled?: boolean } = {},
): FlagEvaluations {
  const { allowed, isPending } = useDashboardSummaryAccess();
  const query = useQuery({
    ...dashboardSummaryQueryOptions(range),
    enabled: enabled && allowed,
    placeholderData: keepPreviousData,
    retry: false,
    retryOnMount: false,
    select: readFlagEvaluations,
  });
  if (!enabled) return { status: 'unavailable' };
  if (isPending) return { status: 'pending' };
  if (!allowed) return { status: 'unavailable' };
  if (query.data)
    return {
      status: 'ready',
      isRefreshing: query.isPlaceholderData,
      ...query.data,
    };
  if (query.isError || query.isSuccess) return { status: 'unavailable' };
  return { status: 'pending' };
}
