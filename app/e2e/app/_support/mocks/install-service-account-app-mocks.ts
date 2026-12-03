import type { Page } from '@playwright/test';
import type { ServiceAccountAppModel } from '../model/service-account-app-model';
import { installMswMocks } from './install-app-mocks';

export function installServiceAccountAppMocks(
  page: Page,
  model: ServiceAccountAppModel,
) {
  return installMswMocks(page, 'serviceAccounts', model);
}
