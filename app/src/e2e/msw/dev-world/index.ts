import { STRIPE_CONNECTOR_NAME } from '@/domains/billing';
import type { GetAttioSyncedRecordsQuery } from '@/api-client/graphql/graphql';
import { ATTIO_CONNECTOR_NAME } from '@/domains/crm-sync';
import { AuditTrailAppModel } from '../../../../e2e/app/_support/model/audit-trail-app-model';
import { BillingAppModel } from '../../../../e2e/app/_support/model/billing-app-model';
import type { StripeStanding } from '../../../../e2e/app/_support/model/billing-capabilities';
import { ConnectorAppModel } from '../../../../e2e/app/_support/model/connector-app-model';
import { CustomerAppModel } from '../../../../e2e/app/_support/model/customer-app-model';
import { DashboardAppModel } from '../../../../e2e/app/_support/model/dashboard-app-model';
import { EntitlementAppModel } from '../../../../e2e/app/_support/model/entitlement-app-model';
import { FeatureCatalogAppModel } from '../../../../e2e/app/_support/model/feature-catalog-app-model';
import { FeatureFlagAppModel } from '../../../../e2e/app/_support/model/feature-flag-app-model';
import { InstanceAppModel } from '../../../../e2e/app/_support/model/instance-app-model';
import { LicenseAppModel } from '../../../../e2e/app/_support/model/license-app-model';
import { NotificationAppModel } from '../../../../e2e/app/_support/model/notification-app-model';
import { PlanAppModel } from '../../../../e2e/app/_support/model/plan-app-model';
import { BetaFeaturesAppModel } from '../../../../e2e/app/_support/model/beta-features-app-model';
import {
  type ReleaseManagementAppInstance,
  ReleaseManagementAppModel,
} from '../../../../e2e/app/_support/model/release-management-app-model';
import type { E2EMswConfig } from '../../../../e2e/app/_support/contracts/msw-slots';
import {
  createAuditTrail,
  createNotifications,
  NOTIFICATION_STREAM_TEMPLATES,
} from './activity';
import {
  createCustomers,
  createEntitlements,
  createLicenseEntitlements,
  createLicenses,
} from './catalog';
import { createAddons } from './addons';
import {
  aiPlatform,
  type AiBilling,
  type AiCatalogue,
  type AiStanding,
  createAiGrants,
  createAiModel,
  createAiPools,
  createAiUsages,
  withAiUsages,
} from './ai';
import { createBillingCapabilities, createBillingInvoices } from './billing';
import {
  createBillingBlocks,
  createBillingSubscriptions,
} from './subscriptions';
import {
  createRetentionStart,
  createUsageReports,
  RETENTION_SLIDE_MS,
} from './usage-history';
import {
  createStripeInvoices,
  createStripeProviders,
  moveInvoiceToStripe,
  moveSubscriptionToStripe,
} from './stripe';
import { createCheckoutSessions } from './checkout-sessions';
import { createDashboardSummary } from './dashboard';
import { createPublishableKeys } from './publishable-keys';
import { createVouchers } from './vouchers';
import { createFeatureCatalog } from './feature-catalog';
import { createFeatureFlags } from './feature-flags';
import {
  createEntitlementResources,
  createEntitlementUsages,
  createInstances,
  INSTANCE_METADATA_FIELDS,
} from './instances';
import { createLicensePrices, BILLED_LICENSE_SLUGS } from './pricing';
import { createReleaseTrain } from './release-train';

const STREAM_DEMO_INTERVAL_MS = 45_000;

/**
 * The records of the mocked console, each declared once: customers and the
 * catalogue (./catalog, ./feature-flags), then the releases and zones
 * (./release-train) and the instances that refer to them all (./instances). Every reference is by the id or slug
 * of a record declared here.
 */
export const createDevWorld = () => {
  const customers = createCustomers();
  const aiPools = createAiPools();
  const entitlements = [...createEntitlements(), ...aiPools];
  const licenses = createLicenses();
  const aiGrants = createAiGrants(licenses, aiPools);
  const licenseEntitlements = [
    ...createLicenseEntitlements(licenses, entitlements),
    ...aiGrants,
  ];
  const instances = createInstances(customers, licenses);

  return {
    ...createReleaseTrain(),
    customers,
    aiGrants,
    aiPools,
    entitlementUsagesByInstance: withAiUsages(
      createEntitlementUsages(instances, licenseEntitlements, entitlements),
      createAiUsages(instances, aiGrants),
    ),
    entitlements,
    featureFlags: createFeatureFlags(),
    instances,
    licenseEntitlements,
    licensePrices: createLicensePrices(licenses),
    licenses,
  };
};

type DevWorld = ReturnType<typeof createDevWorld>;

/** The customers and instances the CRM sync linked to Attio. */
const syncedWithAttio = ({
  customers,
  instances,
}: DevWorld): GetAttioSyncedRecordsQuery => {
  const synced = (
    records: Array<{
      id: string;
      integrations?: Record<string, unknown>;
      name: string;
      slug?: string;
    }>,
  ) => ({
    items: records
      .filter((record) => record.integrations?.[ATTIO_CONNECTOR_NAME])
      .map((record) => ({
        id: record.id,
        integrations: record.integrations ?? {},
        name: record.name,
        slug: record.slug ?? record.id,
      })),
  });
  return { customers: synced(customers), instances: synced(instances) };
};

/** The instances deployed on a zone, as the release pages list them. */
const deployedInstances = ({
  customers,
  instances,
}: DevWorld): ReleaseManagementAppInstance[] =>
  instances.flatMap((instance) =>
    instance.deploymentZoneId
      ? [
          {
            customer: {
              id: instance.customerId,
              name:
                customers.find(
                  (customer) => customer.id === instance.customerId,
                )?.name ?? null,
            },
            deploymentZoneId: instance.deploymentZoneId,
            description: instance.description,
            id: instance.id,
            name: instance.name,
            slug: instance.slug ?? instance.id,
          },
        ]
      : [],
  );

/**
 * The seed of every area, each the world seen through the model of that area,
 * so a link from one area to another leads to a record the other one knows.
 * Each model still keeps its own copy: what a page changes stays in the model
 * of its area, and another area keeps showing the record as it was seeded.
 * The platform flags stay off, as on a self-hosted deployment, except AI
 * credits (`ai-credits`), on unless the console is started with `?ai=off`, and
 * the Plan & usage page (`plan-billing`), on where the build names the Kaiten
 * Cloud the mocks stand for: the organization is on Cloud Starter there
 * (`PlanAppModel`), and Kaiten Cloud sells it Cloud Growth. The Beta features
 * page (`beta-features`) is on there too, with no beta open, as today.
 */
export function createDevMockConfig({
  ai = 'on',
  aiBilling = 'on',
  aiCatalogue = 'default',
  betaFeatures = 'on',
  plan = 'on',
  stripe = 'connected',
}: {
  /** Whether what add-ons can grant on a licence is readable, or refused as with billing off. */
  aiBilling?: AiBilling;
  /** The size of the AI catalogue. */
  aiCatalogue?: AiCatalogue;
  /** Whether AI credits are on: the capability and the platform flag together. */
  ai?: AiStanding;
  /** Whether the organization has the Beta features page: the `beta-features` flag. */
  betaFeatures?: 'on' | 'off';
  /** Whether the organization has the Plan & usage page: the `plan-billing` flag. */
  plan?: 'on' | 'off';
  /** Where the Stripe connector stands: connected to a test account unless the console is started with another. */
  stripe?: StripeStanding;
} = {}): E2EMswConfig {
  const world = createDevWorld();
  const stripeWorld = createStripeInvoices(world);
  const baseInvoices = createBillingInvoices(world);
  // Acme US collects through Stripe: its held renewal is Stripe's, and the invoices
  // before it were pushed there.
  const billingInvoices = {
    ...baseInvoices,
    invoices: [
      ...baseInvoices.invoices.map((invoice) =>
        invoice.id === 'inv-acme-us-held'
          ? moveInvoiceToStripe(invoice)
          : invoice,
      ),
      ...stripeWorld.invoices,
    ],
  };
  const baseSubscriptions = createBillingSubscriptions(world);
  const billingSubscriptions = {
    ...baseSubscriptions,
    subscriptions: baseSubscriptions.subscriptions.map((subscription) =>
      subscription.instanceSlug === 'acme-us'
        ? moveSubscriptionToStripe(subscription)
        : subscription,
    ),
  };
  const { addonCatalogue, attachments } = createAddons(world);
  const { boostedInstances, seed: voucherCatalogue } = createVouchers(world);
  const billingBlocks = createBillingBlocks(
    billingSubscriptions.subscriptions,
    billingInvoices.invoices,
  );
  const instances = new InstanceAppModel({
    billingBlocks: billingBlocks.instances,
    customers: world.customers,
    deploymentZones: world.deploymentZones,
    entitlementExceptions: { catalogue: world.entitlements },
    entitlementUsagesByInstance: world.entitlementUsagesByInstance,
    instances: world.instances,
    licenseEntitlements: world.licenseEntitlements,
    licenses: world.licenses,
    metadataFields: INSTANCE_METADATA_FIELDS,
    retentionStart: createRetentionStart(),
    usageReports: createUsageReports(),
    ...createEntitlementResources(world.entitlements),
  });
  // The API works out where the kept usage begins on each request, from its clock, so a
  // `from` set to the start it named is already behind it: this world moves on too.
  instances.usageHistory.slideRetentionStart(RETENTION_SLIDE_MS);

  const publishableKeys = createPublishableKeys();
  const billing = new BillingAppModel({
    addonCatalogue,
    addons: attachments,
    capabilities: createBillingCapabilities(stripe),
    checkoutSessions: createCheckoutSessions(),
    ...billingInvoices,
    ...billingSubscriptions,
    providerTruth: stripeWorld.providerTruth,
    providers: createStripeProviders(),
    publishableKeys,
    voucherCatalogue,
  });
  // An add-on, or a boost, applies at once, so the effective limits of the instances
  // that hold some already include what they add.
  for (const instanceSlug of new Set([
    ...Object.keys(attachments),
    ...boostedInstances,
  ])) {
    instances.applyAddonContributions(
      instanceSlug,
      billing.instanceAddons.contributionsOf(instanceSlug),
      billing.vouchers.boostsOf(instanceSlug),
    );
  }

  const aiFlags = aiPlatform(ai);
  // The Features are read once: the audit trail dates its events with the history they are told from.
  const featureCatalog = createFeatureCatalog(world);

  return {
    ai: createAiModel({
      billing: aiBilling,
      catalogue: aiCatalogue,
      grants: world.aiGrants,
      licenses: world.licenses,
      pools: world.aiPools,
    }).serializeForMsw(),
    aiCapability: aiFlags.aiCapability,
    flagEvaluations: {
      ...aiFlags.flagEvaluations,
      'plan-billing': plan === 'on',
      'beta-features': betaFeatures === 'on',
    },
    betaFeatures: new BetaFeaturesAppModel().serializeForMsw(),
    auditTrail: new AuditTrailAppModel(
      createAuditTrail({ ...world, features: featureCatalog }),
    ).serializeForMsw(),
    billing: billing.serializeForMsw(),
    connectors: new ConnectorAppModel({
      // Saved with a restricted key of a test account, and active: what routes to
      // Stripe (Acme US) keeps it from being disconnected.
      stripe:
        stripe === 'connected' || stripe === 'connectedLive'
          ? {
              activated: true,
              livemode: stripe === 'connectedLive',
              settings: {
                configured: true,
                connector_name: STRIPE_CONNECTOR_NAME,
                settings: {
                  autoFinalize: true,
                  automaticTax: false,
                  stripeSecretKey: '***',
                  taxBehavior: 'EXCLUSIVE',
                },
              },
            }
          : undefined,
      syncedRecords: syncedWithAttio(world),
    }).serializeForMsw(),
    customers: new CustomerAppModel({
      billingBlocks: billingBlocks.customers,
      customers: world.customers,
      instances: instances.getInstancesWithRelations().instances.items,
    }).serializeForMsw(),
    dashboard: new DashboardAppModel(
      createDashboardSummary(world, {
        invoices: billingInvoices.invoices,
        publishableKeys,
        stripeConnected: stripe === 'connected' || stripe === 'connectedLive',
        subscriptions: billingSubscriptions.subscriptions,
        usageReports: createUsageReports(),
      }),
      { auditTrailDays: 60 },
    ).serializeForMsw(),
    entitlements: new EntitlementAppModel({
      entitlements: world.entitlements,
    }).serializeForMsw(),
    featureCatalog: new FeatureCatalogAppModel(
      featureCatalog,
    ).serializeForMsw(),
    featureFlags: new FeatureFlagAppModel({
      featureFlags: world.featureFlags,
    }).serializeForMsw(),
    instances: instances.serializeForMsw(),
    licenses: new LicenseAppModel({
      billedVersions: BILLED_LICENSE_SLUGS,
      entitlements: world.entitlements,
      // Starter, sold self-serve with a trial, falls back to the free Trial license when
      // a subscription ends, and reminds of the end of a trial five days before.
      familySettings: {
        'family-starter': {
          fallbackLicenseFamilySlug: 'trial',
          trialReminderDays: 5,
        },
      },
      grants: world.licenseEntitlements,
      licenses: world.licenses,
      prices: world.licensePrices,
      // The family sold self-serve is the one a buyer finds in the public catalog. Business
      // is listed too, with a paid version and no fallback, which the console warns about.
      publicFamilyIds: ['family-starter', 'family-business'],
    }).serializeForMsw(),
    notifications: new NotificationAppModel({
      notifications: createNotifications(world.instances),
      streamDemoIntervalMs: STREAM_DEMO_INTERVAL_MS,
      streamDemoTemplates: NOTIFICATION_STREAM_TEMPLATES,
    }).serializeForMsw(),
    plan: new PlanAppModel().serializeForMsw(),
    releaseManagement: new ReleaseManagementAppModel({
      components: world.components,
      deployments: world.deployments,
      deploymentZones: world.deploymentZones,
      instances: deployedInstances(world),
      releases: world.releases,
    }).serializeForMsw(),
  };
}
