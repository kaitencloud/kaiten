import { queryOptions } from '@tanstack/react-query';
import type {
  LicenseMatrixAddonGrantsQuery,
  LicenseMatrixQuery,
} from '@/api-client/graphql/graphql';
import { isApiError, isProblem, isProblemCode } from '@/lib/errors';
import { fetchAllPages, MAX_PAGE_SIZE } from '@/lib/api/pagination';
import { graphqlClient, GraphQLRequestError } from '@/lib/graphql-client';
import {
  LICENSE_MATRIX,
  LICENSE_MATRIX_ADDON_GRANTS,
} from './license-matrix.queries';

export type MatrixVersionGrants =
  LicenseMatrixQuery['licenses']['items'][number];
export type MatrixGrant = MatrixVersionGrants['entitlements'][number];
export type MatrixAddonGrant = NonNullable<
  LicenseMatrixAddonGrantsQuery['license']
>['addonGrants'][number];

/**
 * The matrix's key. `invalidateLicenseLists` and `invalidateLicenseQueries`
 * clear it, so a version or a grant written by this feature redraws the
 * matrix. The add-on grants sit under it. Grants written from the entitlements
 * feature and add-ons written from the add-ons feature do not clear it: the
 * reads are never fresh (`staleTime: 0`), so the matrix reads them again
 * whenever it is shown.
 */
export const licenseMatrixBaseQueryKey = ['licenses', 'matrix'] as const;

/**
 * What every version grants, all pages walked: the number of requests follows
 * the pages of versions, never the versions. A version comes with its grants
 * only, so a console page of versions stays far under the API's complexity
 * limit (pinned by `TestComplexityLimitAdmitsEveryLegitimateQuery`).
 */
export const licenseMatrixQueryOptions = queryOptions({
  queryKey: licenseMatrixBaseQueryKey,
  staleTime: 0,
  queryFn: ({ signal }): Promise<MatrixVersionGrants[]> => {
    const query = LICENSE_MATRIX.toString();

    return fetchAllPages(async (cursor) => {
      const data = await graphqlClient.request<LicenseMatrixQuery>(
        query,
        { cursor, limit: MAX_PAGE_SIZE },
        signal,
      );

      return data.licenses;
    }, signal);
  },
});

/**
 * The add-on grants of a licence family, or why they cannot be read. Not being
 * able to read them is an answer, not a failure: the matrix then shows what the
 * versions grant, without the add-ons.
 */
export type MatrixAddonGrantsAnswer =
  | { readable: true; grants: MatrixAddonGrant[] }
  | { readable: false; reason: 'BILLING_OFF' | 'NO_SCOPE' };

/**
 * What says billing is off rather than broken: off on this deployment
 * (`Billing.Disabled`) or not in the organization's plan
 * (`Billing.NotEntitled`). `Billing.EntitlementCheckUnavailable` is a
 * failure that may pass, not a setting.
 */
const isBillingOff = (code: string) =>
  isProblemCode(code, 'Billing.Disabled') ||
  isProblemCode(code, 'Billing.NotEntitled');

const codesOf = (error: unknown): string[] => {
  if (error instanceof GraphQLRequestError) {
    return error.errors.flatMap((item) =>
      typeof item.extensions?.code === 'string' ? [item.extensions.code] : [],
    );
  }

  return isApiError(error) && isProblem(error.data) && error.data.code
    ? [error.data.code]
    : [];
};

/** A family of the matrix, by its key, and the version its add-on grants are read through. */
export type MatrixAddonFamily = { key: string; versionSlug: string };

/**
 * What add-on versions can grant on a family: the same for every version of
 * it, since an add-on is compatible with a family. Keyed by the family, so
 * that another version picked, or every version shown, reads nothing again;
 * the API reads the family through one of its versions.
 */
export const licenseMatrixAddonGrantsQueryOptions = (
  family: MatrixAddonFamily,
) =>
  queryOptions({
    queryKey: [
      ...licenseMatrixBaseQueryKey,
      'addon-grants',
      family.key,
    ] as const,
    queryFn: async ({ signal }): Promise<MatrixAddonGrantsAnswer> => {
      try {
        const data = await graphqlClient.request<LicenseMatrixAddonGrantsQuery>(
          LICENSE_MATRIX_ADDON_GRANTS.toString(),
          { licenseSlug: family.versionSlug },
          signal,
        );

        return { grants: data.license?.addonGrants ?? [], readable: true };
      } catch (error) {
        const codes = codesOf(error);
        if (codes.some(isBillingOff)) {
          return { readable: false, reason: 'BILLING_OFF' };
        }
        if (codes.some((code) => isProblemCode(code, 'Auth.MissingScope'))) {
          return { readable: false, reason: 'NO_SCOPE' };
        }
        throw error;
      }
    },
    retry: false,
    staleTime: 0,
  });
