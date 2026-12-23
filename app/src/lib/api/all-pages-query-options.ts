import {
  type GetFeatureFlagsResponse,
  type GetInstancesResponse,
  type GetLicenseEntitlementsResponse,
  type GetLicensesResponse,
  getFeatureFlags,
  getInstances,
  getLicenseEntitlements,
  getLicenses,
  type ListComponentsResponse,
  type ListCustomersResponse,
  type ListDeploymentZonesResponse,
  type ListEntitlementGroupsResponse,
  type ListEntitlementsResponse,
  type ListFeaturesResponse,
  type ListHandoffData,
  type ListHandoffResponse,
  type ListInstanceInvoicesResponse,
  type ListInvoicesData,
  type ListInvoicesResponse,
  type ListLicenseFamiliesResponse,
  type ListReleasesResponse,
  listComponents,
  listCustomers,
  listDeploymentZones,
  listEntitlementGroups,
  listEntitlements,
  listFeatures,
  listHandoff,
  listInstanceInvoices,
  listInvoices,
  listLicenseFamilies,
  listReleases,
} from '@/api-client';
import {
  getFeatureFlagsOptions,
  getInstancesOptions,
  getLicenseEntitlementsOptions,
  getLicensesOptions,
  listComponentsOptions,
  listCustomersOptions,
  listDeploymentZonesOptions,
  listEntitlementGroupsOptions,
  listEntitlementsOptions,
  listFeaturesOptions,
  listHandoffOptions,
  listInstanceInvoicesOptions,
  listInvoicesOptions,
  listLicenseFamiliesOptions,
  listReleasesOptions,
} from '@/api-client/@tanstack/react-query.gen';
import { fetchAllPages, MAX_PAGE_SIZE } from './pagination';

// Each of these keeps the query key of the generated first-page options, so
// every invalidation and cache update aimed at that key still lands: only the
// fetch changes, and walks every page. Screens read these lists through here,
// never through the generated options, or the cache would hold a first page
// where a whole list is expected. The lists of billing are walked the same way in
// `all-billing-pages-query-options.ts`.

export type QueryContext = { signal: AbortSignal };

/**
 * The filters of the list of invoices: what narrows it, never where it is read
 * from (the cursor and the page size are the walk's) nor what reorders it
 * (`updatedSince` reads the changes in the order they were made).
 */
export type InvoicesQuery = Omit<
  NonNullable<ListInvoicesData['query']>,
  'cursor' | 'limit' | 'updatedSince'
>;

/**
 * What narrows the handoff queue: the part of it a screen reads. The cursor and
 * the page size are the walk's.
 */
type HandoffQuery = Omit<
  NonNullable<ListHandoffData['query']>,
  'cursor' | 'limit'
>;

// What a list is asked for besides its page: the filters of the operation, which
// every request of the walk repeats.
export const pageRequest = <TQuery extends object>(
  cursor: string | undefined,
  signal: AbortSignal,
  query?: TQuery,
) => ({
  query: { ...query, cursor, limit: MAX_PAGE_SIZE },
  signal,
  throwOnError: true as const,
});

export const allComponentsOptions = () => ({
  ...listComponentsOptions(),
  queryFn: async ({
    signal,
  }: QueryContext): Promise<ListComponentsResponse> => ({
    hasMore: false,
    items: await fetchAllPages(
      async (cursor) =>
        (await listComponents(pageRequest(cursor, signal))).data,
      signal,
    ),
  }),
});

export const allCustomersOptions = () => ({
  ...listCustomersOptions(),
  queryFn: async ({
    signal,
  }: QueryContext): Promise<ListCustomersResponse> => ({
    hasMore: false,
    items: await fetchAllPages(
      async (cursor) => (await listCustomers(pageRequest(cursor, signal))).data,
      signal,
    ),
  }),
});

export const allDeploymentZonesOptions = () => ({
  ...listDeploymentZonesOptions(),
  queryFn: async ({
    signal,
  }: QueryContext): Promise<ListDeploymentZonesResponse> => ({
    hasMore: false,
    items: await fetchAllPages(
      async (cursor) =>
        (await listDeploymentZones(pageRequest(cursor, signal))).data,
      signal,
    ),
  }),
});

export const allEntitlementGroupsOptions = () => ({
  ...listEntitlementGroupsOptions(),
  queryFn: async ({
    signal,
  }: QueryContext): Promise<ListEntitlementGroupsResponse> => ({
    hasMore: false,
    items: await fetchAllPages(
      async (cursor) =>
        (await listEntitlementGroups(pageRequest(cursor, signal))).data,
      signal,
    ),
  }),
});

export const allEntitlementsOptions = () => ({
  ...listEntitlementsOptions(),
  queryFn: async ({
    signal,
  }: QueryContext): Promise<ListEntitlementsResponse> => ({
    hasMore: false,
    items: await fetchAllPages(
      async (cursor) =>
        (await listEntitlements(pageRequest(cursor, signal))).data,
      signal,
    ),
  }),
});

export const allFeatureFlagsOptions = () => ({
  ...getFeatureFlagsOptions(),
  queryFn: async ({
    signal,
  }: QueryContext): Promise<GetFeatureFlagsResponse> => ({
    hasMore: false,
    items: await fetchAllPages(
      async (cursor) =>
        (await getFeatureFlags(pageRequest(cursor, signal))).data,
      signal,
    ),
  }),
});

// The stage and tag filters of the list are not used: the screens read every Feature
// and narrow the rows themselves, as they do for every catalogue list.
export const allFeaturesOptions = () => ({
  ...listFeaturesOptions(),
  queryFn: async ({ signal }: QueryContext): Promise<ListFeaturesResponse> => ({
    hasMore: false,
    items: await fetchAllPages(
      async (cursor) => (await listFeatures(pageRequest(cursor, signal))).data,
      signal,
    ),
  }),
});

/** What narrows the list of Features to those with a live link to one flag, one entitlement or one Release. */
export type FeaturesLinkedQuery =
  | { entitlement: string }
  | { flag: string }
  | { release: string };

// The Features live linked to one flag, one entitlement or one Release: the filter is part of the key, so that
// each object has its own read, and an invalidation of the list of Features still reaches it.
export const allFeaturesLinkedToOptions = (query: FeaturesLinkedQuery) => ({
  ...listFeaturesOptions({ query }),
  queryFn: async ({ signal }: QueryContext): Promise<ListFeaturesResponse> => ({
    hasMore: false,
    items: await fetchAllPages(
      async (cursor) =>
        (await listFeatures(pageRequest(cursor, signal, query))).data,
      signal,
    ),
  }),
});

export const allHandoffOptions = (query: HandoffQuery = {}) => ({
  ...listHandoffOptions({ query }),
  queryFn: async ({ signal }: QueryContext): Promise<ListHandoffResponse> => ({
    hasMore: false,
    items: await fetchAllPages(
      async (cursor) =>
        (await listHandoff(pageRequest(cursor, signal, query))).data,
      signal,
    ),
  }),
});

export const allInstanceInvoicesOptions = (instanceSlug: string) => ({
  ...listInstanceInvoicesOptions({ path: { instanceSlug } }),
  queryFn: async ({
    signal,
  }: QueryContext): Promise<ListInstanceInvoicesResponse> => ({
    hasMore: false,
    items: await fetchAllPages(
      async (cursor) =>
        (
          await listInstanceInvoices({
            ...pageRequest(cursor, signal),
            path: { instanceSlug },
          })
        ).data,
      signal,
    ),
  }),
});

export const allInstancesOptions = () => ({
  ...getInstancesOptions(),
  queryFn: async ({ signal }: QueryContext): Promise<GetInstancesResponse> => ({
    hasMore: false,
    items: await fetchAllPages(
      async (cursor) => (await getInstances(pageRequest(cursor, signal))).data,
      signal,
    ),
  }),
});

export const allInvoicesOptions = (query: InvoicesQuery = {}) => ({
  ...listInvoicesOptions({ query }),
  queryFn: async ({ signal }: QueryContext): Promise<ListInvoicesResponse> => ({
    hasMore: false,
    items: await fetchAllPages(
      async (cursor) =>
        (await listInvoices(pageRequest(cursor, signal, query))).data,
      signal,
    ),
  }),
});

export const allLicenseEntitlementsOptions = (licenseSlug: string) => ({
  ...getLicenseEntitlementsOptions({ path: { licenseSlug } }),
  queryFn: async ({
    signal,
  }: QueryContext): Promise<GetLicenseEntitlementsResponse> => ({
    hasMore: false,
    items: await fetchAllPages(
      async (cursor) =>
        (
          await getLicenseEntitlements({
            ...pageRequest(cursor, signal),
            path: { licenseSlug },
          })
        ).data,
      signal,
    ),
  }),
});

export const allLicenseFamiliesOptions = () => ({
  ...listLicenseFamiliesOptions(),
  queryFn: async ({
    signal,
  }: QueryContext): Promise<ListLicenseFamiliesResponse> => ({
    hasMore: false,
    items: await fetchAllPages(
      async (cursor) =>
        (await listLicenseFamilies(pageRequest(cursor, signal))).data,
      signal,
    ),
  }),
});

export const allLicensesOptions = () => ({
  ...getLicensesOptions(),
  queryFn: async ({ signal }: QueryContext): Promise<GetLicensesResponse> => ({
    hasMore: false,
    items: await fetchAllPages(
      async (cursor) => (await getLicenses(pageRequest(cursor, signal))).data,
      signal,
    ),
  }),
});

export const allReleasesOptions = () => ({
  ...listReleasesOptions(),
  queryFn: async ({ signal }: QueryContext): Promise<ListReleasesResponse> => ({
    hasMore: false,
    items: await fetchAllPages(
      async (cursor) => (await listReleases(pageRequest(cursor, signal))).data,
      signal,
    ),
  }),
});
