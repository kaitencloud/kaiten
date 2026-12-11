import { queryOptions } from '@tanstack/react-query';
import type { DashboardRangeWindow } from '@/api-client';
import { getDashboardSummaryOptions } from '@/api-client/@tanstack/react-query.gen';

/** The periods the summary is computed over, in days. */
export const DASHBOARD_SUMMARY_RANGES = ['7d', '30d', '90d'] as const;

export type DashboardSummaryRange = DashboardRangeWindow['range'];

/** The period the dashboard opens on, and the one a page that reads the summary for itself asks for. */
export const DEFAULT_DASHBOARD_SUMMARY_RANGE =
  '30d' satisfies DashboardSummaryRange;

/**
 * `GET /dashboard/summary`: the console's home in one response, computed in the
 * database over the whole organization for one period. It keeps the generated key,
 * so that an action elsewhere refreshes it through the usual invalidation, and a
 * minute of staleness: the figures are counts over a period, not a live record.
 *
 * The key is the generated one with the period in it, so every page that reads the
 * summary for a period shares one cache entry with the dashboard.
 */
export const dashboardSummaryQueryOptions = (range: DashboardSummaryRange) =>
  queryOptions({
    ...getDashboardSummaryOptions({ query: { range } }),
    staleTime: 60_000,
  });
