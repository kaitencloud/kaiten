import type { Page } from '@playwright/test';
import {
  createFeatureCatalogModel,
  createLinkableEntitlementsModel,
  createLinkableFlagsModel,
} from '../../feature-catalog/feature-catalog.scenarios';
import { createStagedReleaseModel } from '../../release-management/release-management.scenarios';
import type { EntitlementAppModel } from '../model/entitlement-app-model';
import type { FeatureCatalogAppModel } from '../model/feature-catalog-app-model';
import type { FeatureFlagAppModel } from '../model/feature-flag-app-model';
import type { ReleaseManagementAppModel } from '../model/release-management-app-model';
import { installEntitlementAppMocks } from './install-entitlement-app-mocks';
import { installFeatureCatalogAppMocks } from './install-feature-catalog-app-mocks';
import { installFeatureFlagAppMocks } from './install-feature-flag-app-mocks';
import { installReleaseManagementAppMocks } from './install-release-management-app-mocks';

/**
 * The slots of the world the Feature pages of a console are served in: the Features of the
 * product, the Releases of the organization, which the dialog of a change of stage names, with the
 * deployment zones that run them, which the warning of an archive counts, and its
 * feature flags and entitlements, which a Feature is linked to. A spec that needs other Features
 * passes its own model, and the flags, the entitlements and the Releases its Features are linked
 * to when they are not the usual ones. The model installed is the answer, for a spec that arms a
 * refusal on it or reads what the API holds afterwards.
 */
export async function installFeatureCatalogWorld(
  page: Page,
  model: FeatureCatalogAppModel = createFeatureCatalogModel(),
  {
    entitlements = createLinkableEntitlementsModel(),
    flags = createLinkableFlagsModel(),
    releases = createStagedReleaseModel(),
  }: {
    entitlements?: EntitlementAppModel;
    flags?: FeatureFlagAppModel;
    releases?: ReleaseManagementAppModel;
  } = {},
) {
  await installReleaseManagementAppMocks(page, releases);
  await installFeatureFlagAppMocks(page, flags);
  await installEntitlementAppMocks(page, entitlements);
  await installFeatureCatalogAppMocks(page, model);

  return model;
}
