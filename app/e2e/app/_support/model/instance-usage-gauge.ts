import type {
  Entitlement,
  EntitlementUsage,
  Instance,
  LicenseEntitlement,
} from '@/api-client';
import { buildCustomer, buildLicense, TEST_USER } from '../fixtures';
import { EntitlementAppModel } from './entitlement-app-model';
import { InstanceAppModel } from './instance-app-model';

export const USAGE_GAUGE_NOW = Date.parse('2026-11-11T00:00:00Z');
const START = '2026-11-01T00:00:00Z';
const END = '2026-12-01T00:00:00Z';

/** A windowed counter, a soft limit, a lifetime counter and a highest-resource figure. */
export function createUsageGaugeModels() {
  const customer = buildCustomer({
    id: 'customer-acme',
    name: 'Acme',
    slug: 'acme',
  });
  const license = buildLicense({
    id: 'license-pro',
    name: 'Pro',
    slug: 'pro',
    type: 'PAID',
    description: 'Pro plan',
    lifecycleState: 'PUBLISHED',
  });
  const dates = {
    createdAt: START,
    updatedAt: START,
    description: 'Usage counter',
  };
  const definitions: Entitlement[] = [
    {
      ...dates,
      id: 'ent-calls',
      slug: 'calls',
      name: 'Calls',
      type: 'NUMBER',
      aggregationMethod: 'SUM',
      warningThresholdPercent: 80,
      resetPeriod: 'MONTH',
      resetAnchor: 'CALENDAR',
      unitSingular: 'call',
      unitPlural: 'calls',
    },
    {
      ...dates,
      id: 'ent-exports',
      slug: 'exports',
      name: 'Exports',
      type: 'NUMBER',
      aggregationMethod: 'COUNT',
      warningThresholdPercent: 80,
      resetPeriod: 'MONTH',
      resetAnchor: 'CALENDAR',
    },
    {
      ...dates,
      id: 'ent-seats',
      slug: 'seats',
      name: 'Seats',
      type: 'NUMBER',
      aggregationMethod: 'COUNT',
      warningThresholdPercent: 80,
    },
    {
      ...dates,
      id: 'ent-sources',
      slug: 'sources',
      name: 'Sources per resource',
      type: 'NUMBER',
      aggregationMethod: 'SUM',
      warningThresholdPercent: 80,
      resetPeriod: 'MONTH',
      resetAnchor: 'CALENDAR',
      limitScope: 'RESOURCE',
    },
    {
      ...dates,
      id: 'ent-ai-credits',
      slug: 'ai-credits',
      name: 'AI credits',
      type: 'NUMBER_AI_CREDIT',
      aggregationMethod: 'SUM',
      warningThresholdPercent: 80,
      resetPeriod: 'MONTH',
      resetAnchor: 'CALENDAR',
    },
    {
      ...dates,
      id: 'ent-combined',
      slug: 'combined',
      name: 'Combined total',
      type: 'NUMBER',
      aggregationMethod: 'SUM',
      // A defensive read fixture: a warning on a sum must still never be drawn.
      warningThresholdPercent: 80,
      resetPeriod: 'MONTH',
      resetAnchor: 'CALENDAR',
      usageSource: 'COMBINED_USAGE',
      sources: [
        { entitlementSlug: 'calls', weight: '1' },
        { entitlementSlug: 'exports', weight: '1' },
      ],
    },
  ];
  const grants: LicenseEntitlement[] = definitions
    .filter((definition) => definition.slug !== 'combined')
    .map((definition) => ({
      createdAt: START,
      createdBy: TEST_USER,
      updatedAt: START,
      updatedBy: TEST_USER,
      entitlementSlug: definition.slug,
      entitlementName: definition.name,
      entitlementType:
        definition.type === 'NUMBER_AI_CREDIT' ? 'NUMBER_AI_CREDIT' : 'NUMBER',
      licenseId: license.id,
      licenseSlug: license.slug!,
      limitCapExceededOveragePercent: definition.slug === 'exports' ? 10 : 0,
      value: { type: 'number', value: 1000 },
    }));
  const usages: EntitlementUsage[] = grants.map((grant) => ({
    entitlementId: 'ent-' + grant.entitlementSlug,
    entitlementSlug: grant.entitlementSlug!,
    licenseId: license.id,
    licenseSlug: license.slug!,
    source: 'license',
    limit: grant.value,
    limitCapExceededOveragePercent: grant.limitCapExceededOveragePercent,
    value: {
      type: 'number',
      value: grant.entitlementSlug === 'exports' ? 1050 : 600,
    },
    ...(grant.entitlementSlug === 'seats'
      ? {}
      : { currentPeriodStart: START, currentPeriodEnd: END }),
  }));
  const instance: Instance = {
    id: 'instance-acme-prod',
    slug: 'acme-prod',
    name: 'Acme Production',
    description: 'Production environment',
    customerId: customer.id,
    customerSlug: customer.slug!,
    licenseId: license.id,
    licenseSlug: license.slug!,
    startLicenseDate: START,
    endLicenseDate: '2027-11-01T00:00:00Z',
    status: 'HEALTHY',
    metadata: {},
    createdAt: START,
    createdBy: TEST_USER,
    updatedAt: START,
    updatedBy: TEST_USER,
  };
  const instances = new InstanceAppModel({
    customers: [customer],
    licenses: [license],
    instances: [instance],
    licenseEntitlements: grants,
    entitlementUsagesByInstance: { 'acme-prod': usages },
    perResource: { sources: { aggregationMethod: 'SUM' } },
    resources: {
      'acme-prod': {
        sources: [
          {
            resourceKey: 'primary',
            value: 600,
            eventCount: 1,
            periodStart: START,
          },
        ],
      },
    },
  });
  const entitlements = new EntitlementAppModel({ entitlements: definitions });
  // Resolve the sum before serialization as well as in the browser's mock wiring.
  // Its computed value, effective limit and shared window are the API's usage row.
  instances.setEntitlementCatalogue(() => entitlements.listEntitlements());
  return { instances, entitlements };
}
