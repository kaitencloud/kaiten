import type { SerializedAccessAppModel } from '../model/access-app-model';
import type { SerializedAiAppModel } from '../model/ai-app-model';
import type { SerializedAuditTrailAppModel } from '../model/audit-trail-app-model';
import type { SerializedBetaFeaturesAppModel } from '../model/beta-features-app-model';
import type { SerializedBillingAppModel } from '../model/billing-app-model';
import type { SerializedConnectorAppModel } from '../model/connector-app-model';
import type { SerializedCustomerAppModel } from '../model/customer-app-model';
import type { SerializedDashboardAppModel } from '../model/dashboard-app-model';
import type { SerializedEntitlementAppModel } from '../model/entitlement-app-model';
import type { SerializedFeatureCatalogAppModel } from '../model/feature-catalog-app-model';
import type { SerializedFeatureFlagAppModel } from '../model/feature-flag-app-model';
import type { SerializedInstanceAppModel } from '../model/instance-app-model';
import type { SerializedLicenseAppModel } from '../model/license-app-model';
import type { SerializedNotificationAppModel } from '../model/notification-app-model';
import type { SerializedPlanAppModel } from '../model/plan-app-model';
import type { SerializedReleaseManagementAppModel } from '../model/release-management-app-model';
import type { SerializedServiceAccountAppModel } from '../model/service-account-app-model';
import type { SerializedWebhooksAppModel } from '../model/webhooks-app-model';
import type { ServiceAccount } from '@/api-client';

/** Transport-neutral serialized state installed before app navigation. */
export type E2EMswConfig = {
  // The users and the roles of the organization, and the session that manages them: the page of
  // access reads them and writes the users' enablement and the roles.
  access?: SerializedAccessAppModel;
  ai?: SerializedAiAppModel;
  auditTrail?: SerializedAuditTrailAppModel;
  // The betas of the Beta features page: their flags, with their stage, and the
  // toggle saas-api serves. Its flags are answered beside `flagEvaluations`.
  betaFeatures?: SerializedBetaFeaturesAppModel;
  billing?: SerializedBillingAppModel;
  connectors?: SerializedConnectorAppModel;
  customers?: SerializedCustomerAppModel;
  dashboard?: SerializedDashboardAppModel;
  entitlements?: SerializedEntitlementAppModel;
  // The Features of the catalogue, with their stage, their target and their
  // history: the Releases a change of stage may name are the ones this slot is
  // given, or those of `releaseManagement` when the page serves both.
  featureCatalog?: SerializedFeatureCatalogAppModel;
  featureFlags?: SerializedFeatureFlagAppModel;
  // Mocking a backend and opening its platform gate are independent decisions.
  // An absent slot answers with no flags in E2E; dev may opt into passthrough.
  flagEvaluations?: Record<string, boolean>;
  aiCapability?: { enabled: boolean };
  instances?: SerializedInstanceAppModel;
  licenses?: SerializedLicenseAppModel;
  notifications?: SerializedNotificationAppModel;
  // The organization's own Kaiten Cloud plan, behind the Plan & usage page: the
  // session saas-api mints, and what Kaiten Cloud's public surface answers it.
  plan?: SerializedPlanAppModel;
  releaseManagement?: SerializedReleaseManagementAppModel;
  // The service accounts and their tokens, with the creation of an account. A spec installs it
  // or the read-only service account stub below, never both: the first answer wins.
  serviceAccounts?: SerializedServiceAccountAppModel;
  // Kaiten Cloud's outbound webhooks, served by saas-api: a spec that creates,
  // edits or deletes a webhook installs this model. A spec installs it or one of
  // the webhooks stubs below, never both: the first answer wins.
  webhooks?: SerializedWebhooksAppModel;
  // Webhooks are served by Kaiten Cloud's saas-api alone: with neither webhooks
  // stub, the webhooks routes answer 404 in E2E, as a self-hosted deployment's
  // do, and dev may opt into passthrough with the platform flags.
  integrationStubs?: {
    serviceAccount?: ServiceAccount;
    emptyWebhooks?: boolean;
    webhooksNotEntitled?: boolean;
  };
};

export type MswSlotKey = keyof E2EMswConfig;
export type ModelSlotKey = Exclude<
  MswSlotKey,
  'flagEvaluations' | 'aiCapability' | 'integrationStubs'
>;
export type SerializableModel<K extends ModelSlotKey> = {
  serializeForMsw(): NonNullable<E2EMswConfig[K]>;
};
export const E2E_MSW_STORAGE_KEY = '__KAITEN_E2E_MSW__';
