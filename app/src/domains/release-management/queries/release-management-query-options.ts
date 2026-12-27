import { queryOptions } from '@tanstack/react-query';
import type {
  GetReleaseDeploymentsQuery,
  GetReleaseManagementOverviewQuery,
} from '@/api-client/graphql/graphql';
import { fetchAllPages, MAX_PAGE_SIZE } from '@/lib/api/pagination';
import { graphqlClient } from '@/lib/graphql-client';
import {
  GET_RELEASE_DEPLOYMENTS,
  GET_RELEASE_MANAGEMENT_OVERVIEW,
} from './release-management.queries';

export const releaseManagementOverviewBaseQueryKey = [
  'releases',
  'management-overview',
] as const;

export const releaseManagementOverviewQueryOptions = queryOptions({
  queryKey: releaseManagementOverviewBaseQueryKey,
  queryFn: async ({ signal }) => {
    const query = GET_RELEASE_MANAGEMENT_OVERVIEW.toString();
    return fetchAllPages(async (cursor) => {
      const data =
        await graphqlClient.request<GetReleaseManagementOverviewQuery>(
          query,
          {
            cursor,
            limit: MAX_PAGE_SIZE,
          },
          signal,
        );
      return data.releases;
    }, signal);
  },
});

/**
 * Every deployment of a release, newest first. Its key sits under the key of the
 * overview, so that whatever invalidates the overview reads it again too.
 */
export const releaseDeploymentsQueryOptions = (releaseId: string) =>
  queryOptions({
    queryKey: [
      ...releaseManagementOverviewBaseQueryKey,
      'deployments',
      releaseId,
    ],
    queryFn: async ({ signal }) => {
      const data = await graphqlClient.request<GetReleaseDeploymentsQuery>(
        GET_RELEASE_DEPLOYMENTS.toString(),
        { id: releaseId },
        signal,
      );
      return data.release?.deployments ?? [];
    },
  });
