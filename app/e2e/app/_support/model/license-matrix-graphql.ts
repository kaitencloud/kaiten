import type {
  License,
  LicenseEntitlement,
  LicenseEntitlementNote,
} from '@/api-client';
import type { GraphQLVariables } from '../contracts/mock-http';
import { graphqlPage } from './graphql-operations';

/** What the `LicenseMatrix` document reads of the licence model. */
export type LicenseMatrixWorld = {
  listGrants: (slug: string) => LicenseEntitlement[];
  listLicenses: () => License[];
  listNotes: (slug: string) => LicenseEntitlementNote[];
};

/** A grant as `License.entitlements` serves it, with the fields the matrix selects. */
function graphGrant(grant: LicenseEntitlement) {
  const limit =
    grant.value.type === 'number' ? Number(grant.value.value) : null;

  return {
    entitlementSlug: grant.entitlementSlug,
    limitCapExceededOveragePercent:
      limit === null ? null : (grant.limitCapExceededOveragePercent ?? 0),
    unlimited: limit === -1,
    value: grant.value,
  };
}

/**
 * `LicenseMatrix`: every licence version, a page at a time (`limit`, `cursor`),
 * with what it grants and the notes of its cells. The versions themselves come
 * from REST.
 */
export function licenseMatrixAnswer(
  world: LicenseMatrixWorld,
  variables: GraphQLVariables,
) {
  const rows = world.listLicenses().map((license) => ({
    entitlementNotes: world
      .listNotes(license.slug ?? '')
      .map(({ entitlementSlug, note, toDecide }) => ({
        entitlementSlug,
        note,
        toDecide,
      })),
    entitlements: world.listGrants(license.slug ?? '').map(graphGrant),
    slug: license.slug,
  }));

  return { licenses: graphqlPage(rows, variables) };
}
