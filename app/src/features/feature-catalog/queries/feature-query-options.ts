import { infiniteQueryOptions, type QueryClient } from '@tanstack/react-query';
import { listFeatureHistory } from '@/api-client';
import {
  getFeatureOptions,
  listFeatureHistoryInfiniteQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import { allFeaturesOptions } from '@/lib/api/all-pages-query-options';

/** How many entries a page of the timeline holds before "Load more" reads the next. */
export const FEATURE_HISTORY_PAGE_SIZE = 50;

/**
 * Every Feature of the organization, newest first. The list page filters, sorts and pages
 * them in the browser, so the whole list is read (`allFeaturesOptions`), under the key the
 * invalidation of the list reaches.
 */
export const featuresQueryOptions = allFeaturesOptions();

/** One Feature by its slug. */
export const featureQueryOptions = (featureSlug: string) =>
  getFeatureOptions({ path: { featureSlug } });

/**
 * The history of a Feature, a page at a time, newest first. The generated call under the
 * generated key, not `listFeatureHistoryInfiniteOptions`: that one types its `queryFn` as
 * possibly `skipToken` and leaves the paging to its caller. The first page asks for no
 * cursor and each next one for the cursor the last page gave; the order is the server's, and
 * two entries may share an instant, so nothing reads or sorts them by date. A refusal of the
 * first page is the answer the timeline shows: the card does not retry it by itself, neither
 * as the read does nor as the card mounts. A visit to the page (`startFeatureHistoryRead`)
 * reads a first page that was refused and, from a history that has gone stale, every page
 * already loaded; the Retry of the card reads the first page.
 */
export const featureHistoryQueryOptions = (featureSlug: string) => {
  const path = { featureSlug };
  const query = { limit: FEATURE_HISTORY_PAGE_SIZE };

  return infiniteQueryOptions({
    queryKey: listFeatureHistoryInfiniteQueryKey({ path, query }),
    queryFn: async ({ pageParam, signal }) =>
      (
        await listFeatureHistory({
          path,
          query: { ...query, cursor: pageParam },
          signal,
          throwOnError: true,
        })
      ).data,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => (page.hasMore ? page.nextCursor : undefined),
    retry: false,
    retryOnMount: false,
  });
};

/**
 * Why a route is loaded: the page is entered, a link to it is hovered or focused, or its
 * address changed under the page that is shown.
 */
type RouteLoadCause = 'enter' | 'preload' | 'stay';

/**
 * Starts the read of the first page of the history of a Feature, without waiting for it: a route
 * runs it beside the read of the Feature, which the page cannot be drawn without. The cause of
 * the load of the route tells what to do.
 *
 * - `enter`: the page is entered. The first page is prefetched, which leaves a fresh read alone,
 *   joins one that is on its way, and reads a history that has gone stale, every page the
 *   timeline holds, or a first page that was refused. A person who comes back to a Feature whose
 *   history failed finds it read on a production build; the development server mounts the card
 *   twice, which cancels that read and leaves the refusal on the card until its Retry.
 * - `preload`: a link to the page is hovered or focused. The first page is prefetched when the
 *   cache knows nothing of the history, so that a link of the list finds it on its way. A
 *   history the cache holds, in whatever state, is left as it is: the link may be the Edit link
 *   of the page that is shown, and it is the visit that reads what has gone stale.
 * - `stay`: the address changed under the page that is shown, as the edit dialog opens and
 *   closes. Nothing is started: the change says nothing of the history, and a read of it would
 *   fetch every page the timeline holds.
 */
export function startFeatureHistoryRead(
  queryClient: QueryClient,
  featureSlug: string,
  cause: RouteLoadCause,
): void {
  const options = featureHistoryQueryOptions(featureSlug);
  const known = queryClient.getQueryState(options.queryKey) !== undefined;

  if (cause === 'enter' || (cause === 'preload' && !known)) {
    void queryClient.prefetchInfiniteQuery(options);
  }
}
