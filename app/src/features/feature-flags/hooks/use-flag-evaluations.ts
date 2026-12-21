import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { DashboardRangeWindow } from '@/api-client';
import {
  type FlagEvaluation,
  readFlagEvaluations,
} from '@/domains/flag-signals';
import {
  dashboardSummaryQueryOptions,
  type DashboardSummaryRange,
  useDashboardSummaryAccess,
} from '@/domains/instance-standing';

export type FlagEvaluations =
  | { status: 'pending' }
  | { status: 'unavailable' }
  | {
      status: 'ready';
      isRefreshing: boolean;
      window: DashboardRangeWindow;
      evaluationOf: (slug: string) => FlagEvaluation | undefined;
    };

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
