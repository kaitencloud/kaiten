import type { Page } from '@playwright/test';
import {
  createFeatureCatalogModel,
  createLinkableEntitlementsModel,
  createLinkableFlagsModel,
} from '../../feature-catalog/feature-catalog.scenarios';
import { createSupersededReleaseModel } from '../../release-management/release-management.scenarios';
import type { FeatureCatalogAppModel } from '../model/feature-catalog-app-model';
import { installEntitlementAppMocks } from './install-entitlement-app-mocks';
import { installFeatureCatalogAppMocks } from './install-feature-catalog-app-mocks';
import { installFeatureFlagAppMocks } from './install-feature-flag-app-mocks';
import { installReleaseManagementAppMocks } from './install-release-management-app-mocks';

/**
 * The slots of the world the Feature pages of a console are served in: the Features of the
 * product, the Releases of the organization, which the dialog of a change of stage names, and its
 * feature flags and entitlements, which a Feature is linked to. A spec that needs other Features
 * passes its own model. The model installed is the answer, for a
 * spec that arms a refusal on it or reads what the API holds afterwards.
 */
export async function installFeatureCatalogWorld(
  page: Page,
  model: FeatureCatalogAppModel = createFeatureCatalogModel(),
) {
  await installReleaseManagementAppMocks(page, createSupersededReleaseModel());
  await installFeatureFlagAppMocks(page, createLinkableFlagsModel());
  await installEntitlementAppMocks(page, createLinkableEntitlementsModel());
  await installFeatureCatalogAppMocks(page, model);

  return model;
}
