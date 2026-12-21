import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import {
  DEFAULT_DASHBOARD_SUMMARY_RANGE,
  type DashboardSummaryRange,
  dashboardSummaryQueryOptions,
} from '../queries/dashboard-summary';
import {
  type InstanceReadings,
  readInstanceStandings,
} from '../logic/readings';
import { useDashboardSummaryAccess } from './use-dashboard-summary-access';

/**
 * What a page that is not the dashboard knows of the standing of its instances:
 * not yet, not at all, or the readings.
 *
 * `unavailable` is one state for every way the summary cannot be had: the session
 * lacks a scope the summary needs, the API refused the read, or it failed. A page
 * draws without the standing then, with no error and no retry button: the
 * standing is an addition to what it shows, never what it shows.
 */
export type InstanceStandings =
  | { status: 'pending' }
  | { status: 'unavailable' }
  | ({
      status: 'ready';
      /**
       * True while the period asked for is being read and the readings are the
       * previous period's, kept in place: `window.range` says which period they
       * are of.
       */
      isRefreshing: boolean;
    } & InstanceReadings);

const PENDING: InstanceStandings = { status: 'pending' };
const UNAVAILABLE: InstanceStandings = { status: 'unavailable' };

/**
 * The standing of every instance, read from the dashboard summary of `range`
 * (30 days unless the page says otherwise): the entry of the cache the dashboard
 * itself reads, so a page opened from it asks for nothing more.
 *
 * Changing the period keeps the previous period's readings in place while the new
 * one is read (`isRefreshing`), so that what the page drew from them does not
 * leave and come back. A read that fails, for a period asked for after another had
 * been read, is `unavailable`: the page keeps its period control, and another
 * period can be asked for.
 *
 * Nothing is sent unless the session holds the scopes the summary needs
 * (`useDashboardSummaryAccess`), and a refusal is not retried: the page that
 * asked draws without the standing (`unavailable`). A read that fails after it
 * has succeeded keeps the last readings.
 */
export function useInstanceStandings(
  range: DashboardSummaryRange = DEFAULT_DASHBOARD_SUMMARY_RANGE,
): InstanceStandings {
  const { allowed, isPending: isTokenPending } = useDashboardSummaryAccess();
  const { data, isError, isPlaceholderData } = useQuery({
    ...dashboardSummaryQueryOptions(range),
    enabled: allowed,
    placeholderData: keepPreviousData,
    retry: false,
    retryOnMount: false,
    select: readInstanceStandings,
  });

  const ready = useMemo<InstanceStandings | null>(
    () =>
      data
        ? { status: 'ready', isRefreshing: isPlaceholderData, ...data }
        : null,
    [data, isPlaceholderData],
  );

  if (isTokenPending) {
    return PENDING;
  }
  if (!allowed) {
    return UNAVAILABLE;
  }

  return ready ?? (isError ? UNAVAILABLE : PENDING);
}
