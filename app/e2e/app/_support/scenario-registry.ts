/**
 * Canonical browser-free inventory of scenario factories and explicit variants.
 * Consumers execute factories; model constructors validate their API seeds.
 */
import { createUsageGaugeModels } from './model/instance-usage-gauge';
import { aiScenarioChecks } from '../ai/ai.scenarios';
import {
  createAddonsBillingModel,
  createAddonsInstancesModel,
  createAddonsLicensesModel,
  createEmptyAddonsBillingModel,
} from '../addons/addons.scenarios';
import {
  createFallbackMoveAuditTrailModel,
  createUsageEventsAuditTrailModel,
} from '../audit-trail/audit-trail.scenarios';
import {
  createBillingDisabledModel,
  createAddonLinesModel,
  createBillingFeatureGatedModel,
  createBillingFullModel,
  createBillingOutageModel,
  createBillingStackModel,
  createDeletedInstanceModel,
  createEmptyInvoicesModel,
  createInvoicesModel,
  createLongHandoffQueueModel,
  createManyAcmeInvoicesModel,
  createManyInvoicesModel,
  createManyReportsModel,
  createMismatchedTotalsModel,
  createStripeBillingModel,
  createSubscriptionsModel,
} from '../billing/billing.scenarios';
import {
  createLifecycleBillingModel,
  createLifecycleInstancesModel,
  createLifecycleLicensesModel,
  createLifecycleStripeModels,
} from '../billing/lifecycle-world';
import {
  createDisconnectedAttioModel,
  createStripeConnectorModels,
} from '../connectors/connectors.scenarios';
import {
  createCalmDashboardModel,
  createDashboardBillingModel,
  createDashboardFlagsModel,
  createDashboardReadModel,
  createEmptyDashboardModel,
  createRetentionCutDashboardModel,
} from '../dashboard/dashboard.scenarios';
import {
  createNotificationsFeedModel,
  createMixedObjectsFeedModel,
} from '../notifications/notifications.scenarios';
import {
  createEmptyVouchersBillingModel,
  createVouchersBillingModel,
  createVouchersInstancesModel,
  createVouchersLicensesModel,
  createVouchersNotShippedBillingModel,
} from '../vouchers/vouchers.scenarios';
import {
  createWebhooksDeliveriesModel,
  createWebhooksDeliveriesUnavailableModel,
  createWebhooksFormModel,
  createWebhooksLegacyHistoryModel,
  createWebhooksMatrixModel,
  createWebhookWithOtherEventsModel,
  createWebhookWithoutFilterModel,
} from '../webhooks/webhooks.scenarios';
import {
  createCheckoutSessionsBillingModel,
  createCheckoutSessionsCustomersModel,
  createEmptyCheckoutSessionsBillingModel,
} from '../customers/checkout-sessions.scenarios';
import {
  createAnonymousCheckoutCustomerModel,
  createBillingCustomersModel,
  createCustomersListModel,
  createStripeCustomersModels,
  createDeletableCustomerModel,
  createEditableCustomerModel,
  createEmptyCustomersModel,
  createFuzzCustomersReadModel,
} from '../customers/customers.scenarios';
import {
  createCombinableEntitlementsModel,
  createCombinableWithPerResourceModel,
  createCombinedEntitlementModel,
  createDeletableEntitlementModel,
  createEmptyEntitlementsModel,
  createEntitlementsListModel,
  createPeriodicEntitlementModel,
  createReferencedEntitlementModel,
  createResourceEntitlementModel,
  createReferencedLastEntitlementModel,
  createUnitEntitlementModel,
  createIconedEntitlementModel,
  createMonthlyCombinedEntitlementModel,
  createThresholdEntitlementModel,
} from '../entitlements/entitlements.scenarios';
import {
  createEmptyFeatureCatalogModel,
  createFeatureCatalogModel,
  createFeatureLinksCatalogModel,
  createLinkableEntitlementsModel,
  createLinkableFlagsModel,
  createLongHistoryFeatureCatalogModel,
  createLongLinkedEntitlementsModel,
  createLongLinkedFlagsModel,
  createLongLinksFeatureCatalogModel,
  createLongReleaseLinksCatalogModel,
  createLongReleasesModel,
  createManyFeaturesCatalogModel,
  createSevenLinkedFeaturesCatalogModel,
  createUnusualValuesFeatureCatalogModel,
} from '../feature-catalog/feature-catalog.scenarios';
import {
  createEditableFeatureFlagModel,
  createEmptyFeatureFlagsModel,
  createEvaluableFeatureFlagModel,
  createFeatureFlagsListModel,
  createFeatureFlagsAttentionModel,
  createNumberFeatureFlagModel,
  createObjectFeatureFlagModel,
  createTargetingRulesFeatureFlagModel,
  createRolloutCalendarFeatureFlagsModel,
} from '../feature-flags/feature-flags.scenarios';
import {
  createBilledInstancesModel,
  createCustomerScopedInstanceModel,
  createDeletableInstanceModel,
  createDeployableInstanceModel,
  createEditableInstanceModel,
  createEmptyInstancesModel,
  createInstancesListModel,
  createPagedBilledInstancesModels,
  createCombinedUsageInstancesModel,
  createProvenanceInstancesModel,
  createResourcesInstancesModel,
  createTypedMetadataInstanceModel,
} from '../instances/instances.scenarios';
import {
  createSignalsBillingModel,
  createSignalsDashboardModel,
  createSignalsInstancesModel,
} from '../instances/instances.signals.scenarios';
import {
  createAccessAdministratorModel,
  createAccessModel,
  createAccessReaderModel,
} from '../access/access.scenarios';
import {
  createAnonymousCheckoutBillingModel,
  createEmptyPublishableKeysBillingModel,
  createNumericIdPublishableKeyModel,
  createPublishableKeysBillingModel,
  createSdkServiceAccount,
  createServiceAccountsModel,
} from '../integrations/integrations.scenarios';
import {
  createAiMeterCatalogModel,
  createBilledCatalogModel,
  createCombinedGrantsModel,
  createLicenseMatrixAddonsModel,
  createLicenseMatrixAiModel,
  createLicenseMatrixEditModel,
  createLicenseMatrixModel,
  createLicenseMatrixNotesModel,
  createLicenseMatrixSaveModel,
  createDraftPricesModel,
  createFamilySettingsCatalogModel,
  createFreeDraftModel,
  createLicenseCatalogModel,
  createNumberedLicenseFamilyModel,
  createPricedCatalogModel,
  createPricedFamiliesModel,
  createPublicPaidCatalogModel,
  createTwoFlatFeesModel,
} from '../licenses/licenses.scenarios';
import {
  createGrowthPlanModel,
  createPlanModel,
  createPlanSessionRefusedModel,
  createPlanUnavailableOnceModel,
} from '../plan/plan.scenarios';
import {
  createComponentsCatalogModel,
  createDeploymentFlowModel,
  createDeploymentZoneEditModel,
  createDeploymentZoneLifecycleModel,
  createNumericSlugZoneModel,
  createReleaseCreationModel,
  createReleaseManagementReadModel,
  createStagedReleaseModel,
  createSupersededReleaseModel,
} from '../release-management/release-management.scenarios';

export type ScenarioCheck = readonly [name: string, factory: () => unknown];

export const e2eScenarioChecks: readonly ScenarioCheck[] = [
  ['instances/createUsageGaugeModels', createUsageGaugeModels],
  ...aiScenarioChecks,
  ['addons/createAddonsBillingModel', createAddonsBillingModel],
  ['addons/createAddonsInstancesModel', createAddonsInstancesModel],
  ['addons/createAddonsLicensesModel', createAddonsLicensesModel],
  ['addons/createEmptyAddonsBillingModel', createEmptyAddonsBillingModel],
  ['vouchers/createVouchersBillingModel', createVouchersBillingModel],
  ['vouchers/createVouchersInstancesModel', createVouchersInstancesModel],
  ['vouchers/createVouchersLicensesModel', createVouchersLicensesModel],
  ['vouchers/createEmptyVouchersBillingModel', createEmptyVouchersBillingModel],
  [
    'vouchers/createVouchersNotShippedBillingModel',
    createVouchersNotShippedBillingModel,
  ],
  ['connectors/createDisconnectedAttioModel', createDisconnectedAttioModel],
  ['connectors/createStripeConnectorModels', createStripeConnectorModels],
  [
    "connectors/createStripeConnectorModels({ standing: 'connected' })",
    () => createStripeConnectorModels({ standing: 'connected' }),
  ],
  [
    "connectors/createStripeConnectorModels({ standing: 'vaultMissing' })",
    () => createStripeConnectorModels({ standing: 'vaultMissing' }),
  ],
  [
    "connectors/createStripeConnectorModels({ standing: 'notEntitled' })",
    () => createStripeConnectorModels({ standing: 'notEntitled' }),
  ],
  ['billing/createSubscriptionsModel', createSubscriptionsModel],
  ['billing/createAddonLinesModel', createAddonLinesModel],
  ['billing/createLifecycleBillingModel', createLifecycleBillingModel],
  ['billing/createLifecycleInstancesModel', createLifecycleInstancesModel],
  ['billing/createLifecycleLicensesModel', createLifecycleLicensesModel],
  ['billing/createLifecycleStripeModels', createLifecycleStripeModels],
  [
    'billing/createLifecycleStripeModels({ billingEmail: null })',
    () => createLifecycleStripeModels({ billingEmail: null }),
  ],
  [
    "billing/createLifecycleStripeModels({ standing: 'available' })",
    () => createLifecycleStripeModels({ standing: 'available' }),
  ],
  ['customers/createBillingCustomersModel', createBillingCustomersModel],
  ['customers/createStripeCustomersModels', createStripeCustomersModels],
  [
    "customers/createStripeCustomersModels({ standing: 'available' })",
    () => createStripeCustomersModels({ standing: 'available' }),
  ],
  [
    'entitlements/createReferencedEntitlementModel',
    createReferencedEntitlementModel,
  ],
  [
    'entitlements/createReferencedLastEntitlementModel',
    createReferencedLastEntitlementModel,
  ],
  ['instances/createBilledInstancesModel', createBilledInstancesModel],
  ['instances/createSignalsBillingModel', createSignalsBillingModel],
  ['instances/createSignalsDashboardModel', createSignalsDashboardModel],
  ['instances/createSignalsInstancesModel', createSignalsInstancesModel],
  [
    'instances/createCombinedUsageInstancesModel',
    createCombinedUsageInstancesModel,
  ],
  ['instances/createProvenanceInstancesModel', createProvenanceInstancesModel],
  ['instances/createResourcesInstancesModel', createResourcesInstancesModel],
  [
    'instances/createPagedBilledInstancesModels',
    createPagedBilledInstancesModels,
  ],
  ['dashboard/createDashboardReadModel', createDashboardReadModel],
  ['dashboard/createCalmDashboardModel', createCalmDashboardModel],
  ['dashboard/createDashboardBillingModel', createDashboardBillingModel],
  [
    "dashboard/createDashboardBillingModel('appLost')",
    () => createDashboardBillingModel('appLost'),
  ],
  ['dashboard/createDashboardFlagsModel', createDashboardFlagsModel],
  ['dashboard/createEmptyDashboardModel', createEmptyDashboardModel],
  [
    'dashboard/createRetentionCutDashboardModel',
    createRetentionCutDashboardModel,
  ],
  ['notifications/createNotificationsFeedModel', createNotificationsFeedModel],
  ['notifications/createMixedObjectsFeedModel', createMixedObjectsFeedModel],
  [
    'entitlements/createCombinableEntitlementsModel',
    createCombinableEntitlementsModel,
  ],
  [
    'entitlements/createCombinableWithPerResourceModel',
    createCombinableWithPerResourceModel,
  ],
  [
    'entitlements/createCombinedEntitlementModel',
    createCombinedEntitlementModel,
  ],
  [
    'entitlements/createMonthlyCombinedEntitlementModel',
    createMonthlyCombinedEntitlementModel,
  ],
  ['entitlements/createUnitEntitlementModel', createUnitEntitlementModel],
  [
    'entitlements/createResourceEntitlementModel',
    createResourceEntitlementModel,
  ],
  ['entitlements/createIconedEntitlementModel', createIconedEntitlementModel],
  [
    'entitlements/createThresholdEntitlementModel',
    createThresholdEntitlementModel,
  ],
  [
    'licenses/createNumberedLicenseFamilyModel',
    createNumberedLicenseFamilyModel,
  ],
  ['licenses/createPricedCatalogModel', createPricedCatalogModel],
  ['licenses/createAiMeterCatalogModel', createAiMeterCatalogModel],
  ['licenses/createBilledCatalogModel', createBilledCatalogModel],
  ['licenses/createCombinedGrantsModel', createCombinedGrantsModel],
  ['licenses/createLicenseMatrixModel', createLicenseMatrixModel],
  ['licenses/createLicenseMatrixEditModel', createLicenseMatrixEditModel],
  ['licenses/createLicenseMatrixNotesModel', createLicenseMatrixNotesModel],
  ['licenses/createLicenseMatrixAiModel', () => createLicenseMatrixAiModel()],
  [
    'licenses/createLicenseMatrixAiModel({ aiDisabled: true })',
    () => createLicenseMatrixAiModel({ aiDisabled: true }),
  ],
  ['licenses/createLicenseMatrixAddonsModel', createLicenseMatrixAddonsModel],
  [
    'licenses/createLicenseMatrixSaveModel',
    () => createLicenseMatrixSaveModel(),
  ],
  ['licenses/createDraftPricesModel', createDraftPricesModel],
  ['licenses/createFreeDraftModel', createFreeDraftModel],
  ['licenses/createPricedFamiliesModel', createPricedFamiliesModel],
  [
    'licenses/createFamilySettingsCatalogModel',
    createFamilySettingsCatalogModel,
  ],
  ['licenses/createTwoFlatFeesModel', createTwoFlatFeesModel],
  [
    'audit-trail/createUsageEventsAuditTrailModel',
    createUsageEventsAuditTrailModel,
  ],
  [
    'audit-trail/createFallbackMoveAuditTrailModel',
    createFallbackMoveAuditTrailModel,
  ],
  ['billing/createBillingStackModel', createBillingStackModel],
  ['billing/createBillingFullModel', createBillingFullModel],
  ['billing/createBillingFeatureGatedModel', createBillingFeatureGatedModel],
  [
    "billing/createBillingDisabledModel('DEPLOYMENT_DISABLED')",
    () => createBillingDisabledModel('DEPLOYMENT_DISABLED'),
  ],
  [
    "billing/createBillingDisabledModel('NOT_ENTITLED')",
    () => createBillingDisabledModel('NOT_ENTITLED'),
  ],
  [
    "billing/createBillingOutageModel('missingScope')",
    () => createBillingOutageModel('missingScope'),
  ],
  [
    "billing/createBillingOutageModel('unavailable')",
    () => createBillingOutageModel('unavailable'),
  ],
  [
    "billing/createBillingOutageModel('notImplemented')",
    () => createBillingOutageModel('notImplemented'),
  ],
  [
    "billing/createBillingOutageModel('hang')",
    () => createBillingOutageModel('hang'),
  ],
  ['billing/createInvoicesModel', createInvoicesModel],
  ['billing/createStripeBillingModel', createStripeBillingModel],
  [
    "billing/createStripeBillingModel({ sync: 'failing' })",
    () => createStripeBillingModel({ sync: 'failing' }),
  ],
  [
    'billing/createInvoicesModel({ stripe: true })',
    () => createInvoicesModel({ stripe: true }),
  ],
  [
    "billing/createInvoicesModel({ retentionStart: '2026-04-01T00:00:00.000Z' })",
    () => createInvoicesModel({ retentionStart: '2026-04-01T00:00:00.000Z' }),
  ],
  ['billing/createEmptyInvoicesModel', createEmptyInvoicesModel],
  [
    'billing/createInvoicesModel({ retentionMonths: 1 })',
    () => createInvoicesModel({ retentionMonths: 1 }),
  ],
  ['billing/createManyInvoicesModel', createManyInvoicesModel],
  ['billing/createManyAcmeInvoicesModel', createManyAcmeInvoicesModel],
  ['billing/createManyReportsModel', createManyReportsModel],
  ['billing/createLongHandoffQueueModel', createLongHandoffQueueModel],
  ['billing/createDeletedInstanceModel', createDeletedInstanceModel],
  ['billing/createMismatchedTotalsModel', createMismatchedTotalsModel],
  ['customers/createCustomersListModel', createCustomersListModel],
  [
    'customers/createCheckoutSessionsBillingModel',
    createCheckoutSessionsBillingModel,
  ],
  [
    'customers/createEmptyCheckoutSessionsBillingModel',
    createEmptyCheckoutSessionsBillingModel,
  ],
  [
    'customers/createCheckoutSessionsCustomersModel',
    createCheckoutSessionsCustomersModel,
  ],
  [
    'customers/createAnonymousCheckoutCustomerModel',
    createAnonymousCheckoutCustomerModel,
  ],
  ['customers/createEditableCustomerModel', createEditableCustomerModel],
  ['customers/createDeletableCustomerModel', createDeletableCustomerModel],
  ['customers/createEmptyCustomersModel', createEmptyCustomersModel],
  [
    'customers/createFuzzCustomersReadModel(2026042501)',
    () => createFuzzCustomersReadModel(2026042501),
  ],
  [
    'customers/createFuzzCustomersReadModel(2026042502)',
    () => createFuzzCustomersReadModel(2026042502),
  ],
  [
    'customers/createFuzzCustomersReadModel(2026042503)',
    () => createFuzzCustomersReadModel(2026042503),
  ],
  ['entitlements/createEntitlementsListModel', createEntitlementsListModel],
  ['entitlements/createEmptyEntitlementsModel', createEmptyEntitlementsModel],
  [
    'entitlements/createDeletableEntitlementModel',
    createDeletableEntitlementModel,
  ],
  [
    'entitlements/createPeriodicEntitlementModel',
    createPeriodicEntitlementModel,
  ],
  ['feature-catalog/createFeatureCatalogModel', createFeatureCatalogModel],
  [
    'feature-catalog/createFeatureLinksCatalogModel',
    createFeatureLinksCatalogModel,
  ],
  [
    'feature-catalog/createLinkableEntitlementsModel',
    createLinkableEntitlementsModel,
  ],
  ['feature-catalog/createLinkableFlagsModel', createLinkableFlagsModel],
  [
    'feature-catalog/createLongLinkedEntitlementsModel',
    createLongLinkedEntitlementsModel,
  ],
  ['feature-catalog/createLongLinkedFlagsModel', createLongLinkedFlagsModel],
  [
    'feature-catalog/createLongLinksFeatureCatalogModel',
    createLongLinksFeatureCatalogModel,
  ],
  [
    'feature-catalog/createLongReleaseLinksCatalogModel',
    createLongReleaseLinksCatalogModel,
  ],
  ['feature-catalog/createLongReleasesModel', createLongReleasesModel],
  [
    'feature-catalog/createSevenLinkedFeaturesCatalogModel',
    createSevenLinkedFeaturesCatalogModel,
  ],
  [
    'feature-catalog/createEmptyFeatureCatalogModel',
    createEmptyFeatureCatalogModel,
  ],
  [
    'feature-catalog/createLongHistoryFeatureCatalogModel',
    createLongHistoryFeatureCatalogModel,
  ],
  [
    'feature-catalog/createManyFeaturesCatalogModel',
    createManyFeaturesCatalogModel,
  ],
  [
    'feature-catalog/createUnusualValuesFeatureCatalogModel',
    createUnusualValuesFeatureCatalogModel,
  ],
  ['feature-flags/createFeatureFlagsListModel', createFeatureFlagsListModel],
  [
    'feature-flags/createRolloutCalendarFeatureFlagsModel',
    createRolloutCalendarFeatureFlagsModel,
  ],
  [
    'feature-flags/createFeatureFlagsAttentionModel',
    createFeatureFlagsAttentionModel,
  ],
  ['feature-flags/createEmptyFeatureFlagsModel', createEmptyFeatureFlagsModel],
  [
    'feature-flags/createEditableFeatureFlagModel',
    createEditableFeatureFlagModel,
  ],
  [
    'feature-flags/createEvaluableFeatureFlagModel',
    createEvaluableFeatureFlagModel,
  ],
  ['feature-flags/createNumberFeatureFlagModel', createNumberFeatureFlagModel],
  ['feature-flags/createObjectFeatureFlagModel', createObjectFeatureFlagModel],
  [
    'feature-flags/createTargetingRulesFeatureFlagModel',
    createTargetingRulesFeatureFlagModel,
  ],
  ['instances/createInstancesListModel', createInstancesListModel],
  ['instances/createEmptyInstancesModel', createEmptyInstancesModel],
  ['instances/createEditableInstanceModel', createEditableInstanceModel],
  ['instances/createDeletableInstanceModel', createDeletableInstanceModel],
  ['instances/createDeployableInstanceModel', createDeployableInstanceModel],
  [
    'instances/createTypedMetadataInstanceModel',
    createTypedMetadataInstanceModel,
  ],
  [
    'instances/createCustomerScopedInstanceModel',
    createCustomerScopedInstanceModel,
  ],
  ['access/createAccessModel', createAccessModel],
  ['access/createAccessAdministratorModel', createAccessAdministratorModel],
  ['access/createAccessReaderModel', createAccessReaderModel],
  ['integrations/createSdkServiceAccount', createSdkServiceAccount],
  ['integrations/createServiceAccountsModel', createServiceAccountsModel],
  [
    'integrations/createAnonymousCheckoutBillingModel',
    createAnonymousCheckoutBillingModel,
  ],
  [
    'integrations/createPublishableKeysBillingModel',
    createPublishableKeysBillingModel,
  ],
  [
    'integrations/createEmptyPublishableKeysBillingModel',
    createEmptyPublishableKeysBillingModel,
  ],
  [
    'integrations/createNumericIdPublishableKeyModel',
    createNumericIdPublishableKeyModel,
  ],
  ['licenses/createLicenseCatalogModel', createLicenseCatalogModel],
  ['plan/createPlanModel', createPlanModel],
  ['plan/createGrowthPlanModel', createGrowthPlanModel],
  [
    "plan/createPlanSessionRefusedModel('notEnabled')",
    () => createPlanSessionRefusedModel('notEnabled'),
  ],
  ['plan/createPlanUnavailableOnceModel', createPlanUnavailableOnceModel],
  ['webhooks/createWebhooksFormModel', createWebhooksFormModel],
  ['webhooks/createWebhooksMatrixModel', createWebhooksMatrixModel],
  [
    'webhooks/createWebhookWithOtherEventsModel',
    createWebhookWithOtherEventsModel,
  ],
  ['webhooks/createWebhookWithoutFilterModel', createWebhookWithoutFilterModel],
  ['webhooks/createWebhooksDeliveriesModel', createWebhooksDeliveriesModel],
  [
    'webhooks/createWebhooksLegacyHistoryModel',
    createWebhooksLegacyHistoryModel,
  ],
  [
    'webhooks/createWebhooksDeliveriesUnavailableModel',
    createWebhooksDeliveriesUnavailableModel,
  ],
  ['licenses/createPublicPaidCatalogModel', createPublicPaidCatalogModel],
  [
    'release-management/createReleaseManagementReadModel',
    createReleaseManagementReadModel,
  ],
  ['release-management/createReleaseCreationModel', createReleaseCreationModel],
  [
    'release-management/createComponentsCatalogModel',
    createComponentsCatalogModel,
  ],
  [
    'release-management/createDeploymentZoneEditModel',
    createDeploymentZoneEditModel,
  ],
  ['release-management/createDeploymentFlowModel', createDeploymentFlowModel],
  ['release-management/createNumericSlugZoneModel', createNumericSlugZoneModel],
  [
    'release-management/createDeploymentZoneLifecycleModel',
    createDeploymentZoneLifecycleModel,
  ],
  [
    'release-management/createSupersededReleaseModel',
    createSupersededReleaseModel,
  ],
  ['release-management/createStagedReleaseModel', createStagedReleaseModel],
];
