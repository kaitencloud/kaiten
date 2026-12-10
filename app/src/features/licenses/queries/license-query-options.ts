import type { QueryClient } from '@tanstack/react-query';
import { queryOptions } from '@tanstack/react-query';
import { getInstances, getLicenses } from '@/api-client';
import { aiRateCardQueryKey } from '@/domains/ai-credits';
import {
  getLicenseEntitlementsQueryKey,
  getLicenseFamilyQueryKey,
  getLicenseOptions,
  getLicenseQueryKey,
  getLicensesQueryKey,
  listLicenseFamiliesQueryKey,
  listLicensePricesOptions,
} from '@/api-client/@tanstack/react-query.gen';
import {
  allEntitlementsOptions,
  allLicenseEntitlementsOptions,
  allLicenseFamiliesOptions,
  allLicensesOptions,
} from '@/lib/api/all-pages-query-options';
import {
  catalogPricesBaseQueryKey,
  licensesWithPricesBaseQueryKey,
} from '@/domains/billing';
import { fetchAllPages, MAX_PAGE_SIZE } from '@/lib/api/pagination';
import { buildLicensesWithInstancesRows } from '../utils/license-list.utils';
import { licenseMatrixBaseQueryKey } from './license-matrix-query-options';

export const licensesQueryOptions = allLicensesOptions();

// Every family with the version it resolves to. The console names a family,
// and starts its new versions, from that answer rather than applying the
// resolution rule to the versions itself.
export const licenseFamiliesQueryOptions = allLicenseFamiliesOptions();

export const licenseQueryOptions = (licenseSlug: string) =>
  getLicenseOptions({ path: { licenseSlug } });

export const entitlementsQueryOptions = allEntitlementsOptions();

// The prices of one version, in the order the API lists them: display order,
// then id. Billing screens only: where billing is not there the route that reads
// them is not reached (see the guard of the prices route).
export const licensePricesQueryOptions = (licenseSlug: string) =>
  listLicensePricesOptions({ path: { licenseSlug } });

export const licenseEntitlementsQueryOptions = (licenseSlug: string) =>
  allLicenseEntitlementsOptions(licenseSlug);

export const licensesWithInstancesBaseQueryKey = [
  'licenses',
  'with-instances',
] as const;

export const licensesWithInstancesQueryOptions = queryOptions({
  queryKey: licensesWithInstancesBaseQueryKey,
  queryFn: async ({ signal }) => {
    const page = (cursor: string | undefined) => ({
      query: { cursor, limit: MAX_PAGE_SIZE },
      signal,
      throwOnError: true as const,
    });
    const [licenses, instances] = await Promise.all([
      fetchAllPages(
        async (cursor) => (await getLicenses(page(cursor))).data,
        signal,
      ),
      fetchAllPages(
        async (cursor) => (await getInstances(page(cursor))).data,
        signal,
      ),
    ]);

    return buildLicensesWithInstancesRows(licenses, instances);
  },
});

// The license lists, refetched only where they are on screen: a version's own
// change touches one row of them, and a list nobody shows is simply marked
// stale for its next read. The family list is one of them: a version's state,
// default flag or name can change what its family resolves to. So are the
// versions read with their prices, which say how each family is sold and which
// versions are on sale, and the versions the price picker of a voucher names.
export async function invalidateLicenseLists(queryClient: QueryClient) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: getLicensesQueryKey() }),
    queryClient.invalidateQueries({ queryKey: aiRateCardQueryKey }),
    queryClient.invalidateQueries({ queryKey: licenseMatrixBaseQueryKey }),
    queryClient.invalidateQueries({
      queryKey: licensesWithInstancesBaseQueryKey,
    }),
    queryClient.invalidateQueries({ queryKey: licensesWithPricesBaseQueryKey }),
    queryClient.invalidateQueries({ queryKey: catalogPricesBaseQueryKey }),
    queryClient.invalidateQueries({
      queryKey: listLicenseFamiliesQueryKey(),
    }),
  ]);
}

// The families, after a change of one family's own settings (its public listing, its
// fallback, what its trials become, the lead of their reminder): the list that
// carries them, and the family itself. The versions do not change.
export async function invalidateLicenseFamilies(
  queryClient: QueryClient,
  familySlug: string,
) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: listLicenseFamiliesQueryKey() }),
    queryClient.invalidateQueries({
      queryKey: getLicenseFamilyQueryKey({ path: { familySlug } }),
    }),
  ]);
}

// Every license's detail. Moving a family's default changes two versions, and
// only the server knows which one lost the flag, so a stale "Default" badge
// would otherwise survive on that version's page.
export async function invalidateLicenseDetails(queryClient: QueryClient) {
  const [{ _id }] = getLicenseQueryKey({ path: { licenseSlug: '' } });
  await queryClient.invalidateQueries({ queryKey: [{ _id }] });
}

export async function invalidateLicenseQueries(
  queryClient: QueryClient,
  licenseSlug?: string,
) {
  const invalidations: Array<Promise<void>> = [
    queryClient.invalidateQueries({ queryKey: getLicensesQueryKey() }),
    queryClient.invalidateQueries({ queryKey: aiRateCardQueryKey }),
    queryClient.invalidateQueries({ queryKey: licenseMatrixBaseQueryKey }),
    queryClient.invalidateQueries({
      queryKey: licensesWithInstancesBaseQueryKey,
    }),
    queryClient.invalidateQueries({ queryKey: licensesWithPricesBaseQueryKey }),
    queryClient.invalidateQueries({ queryKey: catalogPricesBaseQueryKey }),
    queryClient.invalidateQueries({
      queryKey: listLicenseFamiliesQueryKey(),
    }),
  ];

  if (licenseSlug) {
    invalidations.push(
      queryClient.invalidateQueries({
        queryKey: getLicenseQueryKey({ path: { licenseSlug } }),
      }),
    );
    invalidations.push(
      queryClient.invalidateQueries({
        queryKey: getLicenseEntitlementsQueryKey({ path: { licenseSlug } }),
      }),
    );
  }

  await Promise.all(invalidations);

  const refetches: Array<Promise<unknown>> = [
    queryClient.fetchQuery(licensesQueryOptions),
    queryClient.fetchQuery(licensesWithInstancesQueryOptions),
    queryClient.fetchQuery(licenseFamiliesQueryOptions),
  ];

  if (licenseSlug) {
    refetches.push(queryClient.fetchQuery(licenseQueryOptions(licenseSlug)));
    refetches.push(
      queryClient.fetchQuery(licenseEntitlementsQueryOptions(licenseSlug)),
    );
  }

  await Promise.all(refetches);
}
