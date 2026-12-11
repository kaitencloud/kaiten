import { useQuery } from '@tanstack/react-query';
import {
  type DashboardSummaryRange,
  dashboardSummaryQueryOptions,
} from '../queries/dashboard-summary';
import { readInstanceStandings, type StandingWindow } from '../logic/readings';

/**
 * The window the summary of `range` was read over, if that summary is already in the
 * cache, and null if it is not. It never asks for it: it is for saying what a period
 * that is not the one in use covers, without reading the period just to say it. It
 * follows the cache, so the window comes once the period has been read.
 */
export function useCachedStandingWindow(
  range: DashboardSummaryRange,
): StandingWindow | null {
  const { data } = useQuery({
    ...dashboardSummaryQueryOptions(range),
    enabled: false,
    retry: false,
    select: (summary) => readInstanceStandings(summary).window,
  });

  return data ?? null;
}
