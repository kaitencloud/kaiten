import type { License } from '@/api-client';
import type { GraphQLVariables } from '../contracts/mock-http';
import { BillingProblem } from './billing-problem';

/** An add-on version that grants an entitlement on a licence family, as `License.addonGrants` selects it. */
export type LicenseAddonGrant = {
  addonFamilySlug: string;
  addonName: string;
  addonSlug: string;
  entitlementSlug: string;
  lifecycleState: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
};

/** What add-ons grant on the families of the catalogue, by family id, and the families whose read fails. */
export type LicenseAddonGrantsSeed = {
  /** What add-on versions grant, by licence family id: the same for every version of the family. */
  byFamily?: Record<string, LicenseAddonGrant[]>;
  /**
   * Families whose read fails as the licensing authority's check does while
   * it cannot answer (`Billing.EntitlementCheckUnavailable`): a failure that
   * may pass, not a setting.
   */
  failing?: string[];
};

/**
 * `LicenseMatrixAddonGrants`: what add-ons grant on the family of the version
 * the variables name, read the same through any of its versions. The AI slot
 * answers it from its own add-ons when it is installed; the licence slot
 * answers it from its seed otherwise.
 */
export function licenseAddonGrantsAnswer(
  licenses: readonly License[],
  seed: LicenseAddonGrantsSeed,
  variables: GraphQLVariables,
) {
  const slug =
    typeof variables?.licenseSlug === 'string' ? variables.licenseSlug : '';
  const license = licenses.find((candidate) => candidate.slug === slug);
  const family = license?.familyId ?? license?.id ?? '';
  if (seed.failing?.includes(family)) {
    throw new BillingProblem(
      200,
      'Billing.EntitlementCheckUnavailable',
      'the licensing authority could not be reached: try again',
    );
  }
  return {
    license: license
      ? { addonGrants: structuredClone(seed.byFamily?.[family] ?? []), slug }
      : null,
  };
}
