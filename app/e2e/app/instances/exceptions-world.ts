import type { Page } from '@playwright/test';
import type { Entitlement, EntitlementException } from '@/api-client';
import { BILLED_NOW } from '../billing/billed-instances';
import { buildEntitlement, buildGrant } from '../_support/fixtures';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { BillingAppModel } from '../_support/model/billing-app-model';
import { billingCapabilitiesProfiles } from '../_support/model/billing-capabilities';
import { identityProvenance } from '../_support/model/effective-entitlement';
import { InstanceAppModel } from '../_support/model/instance-app-model';
import { LicenseAppModel } from '../_support/model/license-app-model';
import {
  createVouchersInstancesModel,
  createVouchersLicensesModel,
} from '../vouchers/vouchers.scenarios';

// The world of the entitlement exceptions of an instance: Initech Production on Pro, with SSO
// granted to its license, and the exceptions it holds.

/** The Entitlements tab of the instance. */
export const EXCEPTIONS_TAB = '/customers/instances/initech-prod/entitlements';
export const SSO = buildEntitlement({
  name: 'SSO',
  slug: 'sso',
  type: 'BOOLEAN',
});

export const exceptionRow = (
  overrides: Partial<EntitlementException> = {},
): EntitlementException => ({
  id: 'exception-sso',
  instanceSlug: 'initech-prod',
  entitlementSlug: 'sso',
  entitlementType: 'BOOLEAN',
  kind: 'SET',
  value: false,
  reason: 'Private evaluation reason',
  startsAt: '2026-10-01T09:00:00Z',
  endsAt: '2026-11-01T09:00:00Z',
  status: 'ACTIVE',
  createdAt: BILLED_NOW,
  revokedAt: null,
  ...overrides,
});

/**
 * Installs the world with the given exceptions and, beside SSO, the entitlements of the catalogue a
 * spec reads. The billing slot is the one of a deployment where billing is off unless a spec gives
 * its own, so that the Billing tab is there for a spec that leaves a dialog for it.
 */
export async function installExceptionsWorld(
  page: Page,
  rows: EntitlementException[] = [],
  billing = new BillingAppModel({
    capabilities: billingCapabilitiesProfiles.disabled('DEPLOYMENT_DISABLED'),
  }),
  extraEntitlements: Entitlement[] = [],
) {
  const licenseState = createVouchersLicensesModel().serializeForMsw();
  const license = licenseState.licenses.find((item) => item.slug === 'pro')!;
  const grant = buildGrant({ entitlement: SSO, license, value: true });
  licenseState.entitlements.push(SSO, ...extraEntitlements);
  licenseState.pricing.grants.push(grant);
  const licenses = LicenseAppModel.fromSerialized(licenseState);

  // The exception lowers an existing BOOLEAN grant, as in S22-076(b).
  const instanceState = createVouchersInstancesModel().serializeForMsw();
  instanceState.licenseEntitlements.push(grant);
  instanceState.entitlementUsagesByInstance['initech-prod']!.push({
    entitlementId: SSO.id,
    entitlementSlug: 'sso',
    licenseId: license.id,
    licenseSlug: license.slug!,
    source: 'license',
    value: grant.value,
    limit: grant.value,
    provenance: identityProvenance(grant),
  });
  instanceState.entitlementExceptions = {
    catalogue: licenseState.entitlements,
    rows,
  };
  const instances = InstanceAppModel.fromSerialized(instanceState);
  await installInstanceAppMocks(page, instances);
  await installLicenseAppMocks(page, licenses);
  await installBillingAppMocks(page, billing);
}
