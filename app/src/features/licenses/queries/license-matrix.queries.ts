import { graphql } from '@/api-client/graphql';

/**
 * What every licence version grants, and the note and "to decide" mark of each
 * of its cells, a page of versions per request: the matrix's cells. The versions themselves, their families and their instances,
 * and the entitlements its rows are, come from the reads the list already has.
 */
export const LICENSE_MATRIX = graphql(`
  query LicenseMatrix($limit: Int, $cursor: String) {
    licenses(limit: $limit, cursor: $cursor) {
      nextCursor
      hasMore
      items {
        slug
        entitlements { entitlementSlug value unlimited limitCapExceededOveragePercent }
        entitlementNotes { entitlementSlug note toDecide }
      }
    }
  }
`);

/**
 * What add-on versions can grant on one licence's family, for the cells a
 * family does not grant itself. A document of its own: the field needs billing
 * to be on and the add-on read scope, and a refusal of either fails the whole
 * document, which must not take the matrix down with it.
 */
export const LICENSE_MATRIX_ADDON_GRANTS = graphql(`
  query LicenseMatrixAddonGrants($licenseSlug: String!) {
    license(slug: $licenseSlug) {
      slug
      addonGrants { entitlementSlug addonSlug addonFamilySlug addonName lifecycleState }
    }
  }
`);
