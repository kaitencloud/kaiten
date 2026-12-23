import { HttpResponse, http } from 'msw/http';
import env from '@/env';
import type { E2EMswConfig } from '../../../e2e/app/_support/contracts/msw-slots';
import { AccessAppModel } from '../../../e2e/app/_support/model/access-app-model';
import { AiAppModel } from '../../../e2e/app/_support/model/ai-app-model';
import { AuditTrailAppModel } from '../../../e2e/app/_support/model/audit-trail-app-model';
import { BetaFeaturesAppModel } from '../../../e2e/app/_support/model/beta-features-app-model';
import { BillingAppModel } from '../../../e2e/app/_support/model/billing-app-model';
import { ConnectorAppModel } from '../../../e2e/app/_support/model/connector-app-model';
import { CustomerAppModel } from '../../../e2e/app/_support/model/customer-app-model';
import { DashboardAppModel } from '../../../e2e/app/_support/model/dashboard-app-model';
import { EntitlementAppModel } from '../../../e2e/app/_support/model/entitlement-app-model';
import { FeatureCatalogAppModel } from '../../../e2e/app/_support/model/feature-catalog-app-model';
import { FeatureFlagAppModel } from '../../../e2e/app/_support/model/feature-flag-app-model';
import { InstanceAppModel } from '../../../e2e/app/_support/model/instance-app-model';
import { LicenseAppModel } from '../../../e2e/app/_support/model/license-app-model';
import { NotificationAppModel } from '../../../e2e/app/_support/model/notification-app-model';
import { PlanAppModel } from '../../../e2e/app/_support/model/plan-app-model';
import { NO_PLATFORM_FLAGS } from '../../../e2e/app/_support/model/platform-flags';
import type { LicenseCatalogue } from '../../../e2e/app/_support/model/graphql-operations';
import { createPreviewWorld } from '../../../e2e/app/_support/model/license-preview-world';
import { ReleaseManagementAppModel } from '../../../e2e/app/_support/model/release-management-app-model';
import { ServiceAccountAppModel } from '../../../e2e/app/_support/model/service-account-app-model';
import { WebhooksAppModel } from '../../../e2e/app/_support/model/webhooks-app-model';
import { accessHandlers } from './access-handlers';
import { aiHandlers } from './ai-handlers';
import { auditTrailHandlers } from './audit-trail-handlers';
import { betaFeaturesHandlers } from './beta-features-handlers';
import { billingHandlers } from './billing-handlers';
import { connectorHandlers } from './connector-handlers';
import { customerHandlers } from './customer-handlers';
import { dashboardHandlers } from './dashboard-handlers';
import { entitlementHandlers } from './entitlement-handlers';
import { featureCatalogHandlers } from './feature-catalog-handlers';
import { featureFlagHandlers } from './feature-flag-handlers';
import { flagEvaluationHandlers } from './flag-evaluation-handlers';
import { withFallbacksLast } from './handler-factory';
import { instanceHandlers } from './instance-handlers';
import { licenseHandlers } from './license-handlers';
import { notificationHandlers } from './notification-handlers';
import { openRouterHandlers } from './openrouter-handlers';
import type { persistSlot } from './persistence';
import { type MockedKaitenCloud, planHandlers } from './plan-handlers';
import { releaseManagementHandlers } from './release-management-handlers';
import { serviceAccountHandlers } from './service-account-handlers';
import {
  integrationStubHandlers,
  noWebhooksServiceHandler,
} from './integration-stub-handlers';
import { shellHandlers } from './shell-handlers';
import { webhooksHandlers } from './webhooks-handlers';

/** The same first-match assembly in Node tests and in the browser. */
export function createMockHandlers(
  effectiveConfig: E2EMswConfig,
  // What Kaiten Cloud decides about the organization when no slot says: its
  // platform flags, and whether it is served webhooks. 'off' answers as a
  // self-hosted deployment would; 'passthrough' leaves it to the real stack.
  unmockedPlatform: 'off' | 'passthrough' = 'off',
  persist: typeof persistSlot = () => {},
  strict = false,
  // Where the Kaiten Cloud of the Plan & usage page answers, and the key it knows:
  // the build's own platform settings, which `dev:mock` and the app suite name.
  kaitenCloud: MockedKaitenCloud = {
    apiUrl: env.PLATFORM_API_URL,
    publishableKey: env.PLATFORM_PUBLISHABLE_KEY,
  },
) {
  const access = effectiveConfig.access
    ? AccessAppModel.fromSerialized(effectiveConfig.access)
    : null;
  const ai = effectiveConfig.ai
    ? AiAppModel.fromSerialized(effectiveConfig.ai)
    : null;
  const auditTrail = effectiveConfig.auditTrail
    ? AuditTrailAppModel.fromSerialized(effectiveConfig.auditTrail)
    : null;
  const betaFeatures = effectiveConfig.betaFeatures
    ? BetaFeaturesAppModel.fromSerialized(effectiveConfig.betaFeatures)
    : null;
  const billing = effectiveConfig.billing
    ? BillingAppModel.fromSerialized(effectiveConfig.billing)
    : null;
  const connectors = effectiveConfig.connectors
    ? ConnectorAppModel.fromSerialized(effectiveConfig.connectors)
    : null;
  const customers = effectiveConfig.customers
    ? CustomerAppModel.fromSerialized(effectiveConfig.customers)
    : null;
  const dashboard = effectiveConfig.dashboard
    ? DashboardAppModel.fromSerialized(effectiveConfig.dashboard)
    : null;
  const entitlements = effectiveConfig.entitlements
    ? EntitlementAppModel.fromSerialized(effectiveConfig.entitlements)
    : null;
  const featureCatalog = effectiveConfig.featureCatalog
    ? FeatureCatalogAppModel.fromSerialized(effectiveConfig.featureCatalog)
    : null;
  const featureFlags = effectiveConfig.featureFlags
    ? FeatureFlagAppModel.fromSerialized(effectiveConfig.featureFlags)
    : null;
  const instances = effectiveConfig.instances
    ? InstanceAppModel.fromSerialized(effectiveConfig.instances)
    : null;
  const licenses = effectiveConfig.licenses
    ? LicenseAppModel.fromSerialized(effectiveConfig.licenses)
    : null;
  const notifications = effectiveConfig.notifications
    ? NotificationAppModel.fromSerialized(effectiveConfig.notifications)
    : null;
  const plan = effectiveConfig.plan
    ? PlanAppModel.fromSerialized(effectiveConfig.plan)
    : null;
  const releaseManagement = effectiveConfig.releaseManagement
    ? ReleaseManagementAppModel.fromSerialized(
        effectiveConfig.releaseManagement,
      )
    : null;
  const serviceAccounts = effectiveConfig.serviceAccounts
    ? ServiceAccountAppModel.fromSerialized(effectiveConfig.serviceAccounts)
    : null;
  const webhooks = effectiveConfig.webhooks
    ? WebhooksAppModel.fromSerialized(effectiveConfig.webhooks)
    : null;
  // Stripe is billing's provider and the connectors' connector: when the page
  // serves both, connecting it in one is seen by the other, and the billing
  // e-mail of a customer typed on its page is the one a move to Stripe finds.
  if (billing && connectors) {
    connectors.setStripeWorld({
      hasMappedCustomers: () => billing.providers.hasCustomers(),
      onConnected: (livemode) => {
        billing.setStripeConnection(true, livemode);
        persist('billing', billing.serializeForMsw());
      },
      onDisconnected: () => {
        billing.setStripeConnection(false);
        persist('billing', billing.serializeForMsw());
      },
      routing: () => billing.stripeRouting(),
      standing: () => billing.stripeStanding(),
    });
  }
  if (billing && customers) {
    billing.setEmailSource((customerSlug) => {
      try {
        return customers.getCustomer(customerSlug).billingEmail ?? undefined;
      } catch {
        // A customer this page does not serve: billing's own copy answers.
        return undefined;
      }
    });
  }
  // The combined entitlements an instance reads are computed from the catalogue of the
  // entitlements, as the API does when it serves the usage.
  if (instances && entitlements) {
    instances.setEntitlementCatalogue(() => entitlements.listEntitlements());
  }
  // The Releases a change of stage or a link may name are the organization's: when the page
  // serves them too, a Release created or deleted there is seen by the Features, and one it
  // deleted ends the entries that named it (below, where its handlers are made). So are the
  // deployment zones: a Feature that is archived is told of those that run a Release named for it.
  if (featureCatalog && releaseManagement) {
    featureCatalog.linkReleases(() => releaseManagement.listReleases());
    featureCatalog.linkZones(() => releaseManagement.listDeploymentZones());
  }
  // The flags and the entitlements a Feature is linked to are the organization's: when the page
  // serves them too, a flag renamed there is the one a link shows, and one it deleted ends its
  // link (below, where their handlers are made). AI usage is the capability the page declares.
  if (featureCatalog && featureFlags) {
    featureCatalog.linkFlags(() => featureFlags.listFeatureFlags());
  }
  if (featureCatalog && entitlements) {
    featureCatalog.linkEntitlements(() => entitlements.listEntitlements());
  }
  if (featureCatalog && effectiveConfig.aiCapability) {
    const capability = effectiveConfig.aiCapability;
    featureCatalog.linkAiPolicy(() => capability.enabled);
  }
  // The preview of a license invoice names add-ons, instances and vouchers, which are
  // billing's and the instances': it reads them from the slots this page serves.
  if (licenses && (billing || instances)) {
    licenses.setPreviewWorld(
      createPreviewWorld({
        billing: billing ?? undefined,
        instances: instances ?? undefined,
      }),
    );
  }
  const flagEvaluations =
    effectiveConfig.flagEvaluations ??
    (unmockedPlatform === 'off' ? NO_PLATFORM_FLAGS : null);

  // Where the licenses and their prices are, for the one document of billing that
  // reads both: the slot of the licenses has them, and a page with instances and
  // billing has the licenses of its instances and the prices billing knows.
  // Whichever answers `GET /licenses` answers here too.
  const licenseCatalogue: LicenseCatalogue | undefined = licenses
    ? {
        licenses: () => licenses.listLicenses(),
        prices: (slug, filter) => licenses.listPrices(slug, filter),
      }
    : instances && billing
      ? {
          licenses: () => instances.listLicenses(),
          prices: (slug, filter) =>
            billing.subscriptions.listPrices(slug, filter),
        }
      : undefined;

  // Preserve first-match ownership and the original slot registration order.
  // Explicit sibling fallbacks are sorted last, after all installed owners.
  const handlers = [
    http.get('*/ai/capabilities', () =>
      HttpResponse.json(effectiveConfig.aiCapability ?? { enabled: false }, {
        headers: { 'Cache-Control': 'no-store' },
      }),
    ),
    ...(access
      ? accessHandlers(access, () =>
          persist('access', access.serializeForMsw()),
        )
      : []),
    ...(ai
      ? [
          ...aiHandlers(ai, () => persist('ai', ai.serializeForMsw()), {
            // The pool's usage is the instances': a refund lowers its counter.
            onRefund: instances
              ? ({ credits, entitlementSlug, instanceSlug }) => {
                  instances.refundAiCredits(
                    instanceSlug,
                    entitlementSlug,
                    credits,
                  );
                  persist('instances', instances.serializeForMsw());
                }
              : undefined,
          }),
          ...openRouterHandlers(),
        ]
      : []),
    ...(auditTrail ? auditTrailHandlers(auditTrail) : []),
    ...(billing
      ? billingHandlers(
          billing,
          () => persist('billing', billing.serializeForMsw()),
          // An add-on, or a boost, applies at once: the instances, when this page
          // serves them, read the effective values of the instance it changed again.
          instances
            ? {
                syncEffectiveValues: (instanceSlug) => {
                  instances.applyAddonContributions(
                    instanceSlug,
                    billing.instanceAddons.contributionsOf(instanceSlug),
                    billing.vouchers.boostsOf(instanceSlug),
                  );
                  persist('instances', instances.serializeForMsw());
                },
              }
            : undefined,
          licenseCatalogue,
        )
      : []),
    ...(licenses
      ? licenseHandlers(licenses, () =>
          persist('licenses', licenses.serializeForMsw()),
        )
      : []),
    ...(connectors
      ? connectorHandlers(connectors, () =>
          persist('connectors', connectors.serializeForMsw()),
        )
      : []),
    ...(customers
      ? customerHandlers(customers, () =>
          persist('customers', customers.serializeForMsw()),
        )
      : []),
    ...(dashboard ? dashboardHandlers(dashboard) : []),
    ...(entitlements
      ? entitlementHandlers(
          entitlements,
          () => persist('entitlements', entitlements.serializeForMsw()),
          {
            // The links the Features had to it end with it.
            onDeleted: featureCatalog
              ? (entitlement) => {
                  featureCatalog.entitlementDeleted(entitlement);
                  persist('featureCatalog', featureCatalog.serializeForMsw());
                }
              : undefined,
          },
        )
      : []),
    ...(featureCatalog
      ? featureCatalogHandlers(featureCatalog, () =>
          persist('featureCatalog', featureCatalog.serializeForMsw()),
        )
      : []),
    ...(featureFlags
      ? featureFlagHandlers(
          featureFlags,
          () => persist('featureFlags', featureFlags.serializeForMsw()),
          {
            // The link a Feature had to it ends with it.
            onDeleted: featureCatalog
              ? (flag) => {
                  featureCatalog.flagDeleted(flag);
                  persist('featureCatalog', featureCatalog.serializeForMsw());
                }
              : undefined,
          },
        )
      : []),
    // The betas' flags are answered in the same bulk evaluation as the others,
    // so their handler stands in for the plain one when the slot is installed.
    ...(betaFeatures
      ? betaFeaturesHandlers(betaFeatures, flagEvaluations ?? {}, () =>
          persist('betaFeatures', betaFeatures.serializeForMsw()),
        )
      : flagEvaluations
        ? flagEvaluationHandlers(flagEvaluations)
        : []),
    ...(instances
      ? instanceHandlers(instances, () =>
          persist('instances', instances.serializeForMsw()),
        )
      : []),
    ...(notifications
      ? notificationHandlers(notifications, () =>
          persist('notifications', notifications.serializeForMsw()),
        )
      : []),
    ...(plan
      ? planHandlers(
          plan,
          () => persist('plan', plan.serializeForMsw()),
          kaitenCloud,
        )
      : []),
    ...(releaseManagement
      ? releaseManagementHandlers(
          releaseManagement,
          () =>
            persist('releaseManagement', releaseManagement.serializeForMsw()),
          {
            // The entries of the Features that named it end with it.
            onDeleted: featureCatalog
              ? (release) => {
                  featureCatalog.releaseDeleted(release);
                  persist('featureCatalog', featureCatalog.serializeForMsw());
                }
              : undefined,
          },
        )
      : []),
    // Before the stub that serves the same routes read-only.
    ...(serviceAccounts
      ? serviceAccountHandlers(serviceAccounts, () =>
          persist('serviceAccounts', serviceAccounts.serializeForMsw()),
        )
      : []),
    // Before the stubs and the 404 of a deployment without saas-api.
    ...(webhooks
      ? webhooksHandlers(webhooks, () =>
          persist('webhooks', webhooks.serializeForMsw()),
        )
      : []),
    ...(effectiveConfig.integrationStubs
      ? integrationStubHandlers(effectiveConfig.integrationStubs)
      : []),
    // After the stubs, which say otherwise: no saas-api, no webhooks.
    ...(unmockedPlatform === 'off' ? [noWebhooksServiceHandler] : []),
  ];
  return [...withFallbacksLast(handlers), ...(strict ? shellHandlers() : [])];
}

export const undeclaredApiRequest = http.all(
  /\/api(?:\/|$)/,
  async ({ request }) => {
    const operation = request.url.endsWith('/graphql')
      ? (
          (await request
            .clone()
            .json()
            .catch(() => ({}))) as { operationName?: string } | null
        )?.operationName
      : undefined;
    console.error(
      `[MSW] Unhandled API request: ${request.method} ${request.url}${operation ? ` (${operation})` : ''}`,
    );
    return HttpResponse.error();
  },
);
