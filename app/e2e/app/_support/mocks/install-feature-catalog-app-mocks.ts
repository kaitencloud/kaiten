import type { Page } from '@playwright/test';
import type { FeatureCatalogAppModel } from '../model/feature-catalog-app-model';
import { installMswMocks } from './install-app-mocks';

export function installFeatureCatalogAppMocks(
  page: Page,
  model: FeatureCatalogAppModel,
) {
  return installMswMocks(page, 'featureCatalog', model);
}
