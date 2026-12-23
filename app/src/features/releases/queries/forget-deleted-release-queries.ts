import type { QueryClient } from '@tanstack/react-query';
import { getReleaseBySlugQueryKey } from '@/api-client/@tanstack/react-query.gen';

/**
 * Drops the detail of a release that was deleted, rather than invalidating it: reading it again
 * answers 404, three times over, before the page is left. Call it once nothing shows the release
 * any more, or with `inactive` to drop it only where nothing does.
 */
export function forgetDeletedReleaseQueries(
  queryClient: QueryClient,
  releaseSlug: string,
  type: 'all' | 'inactive' = 'all',
) {
  queryClient.removeQueries({
    queryKey: getReleaseBySlugQueryKey({ path: { releaseSlug } }),
    type,
  });
}
