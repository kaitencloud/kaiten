import type { Page } from '@playwright/test';
import type { AccessAppModel } from '../model/access-app-model';
import { installMswMocks } from './install-app-mocks';

export function installAccessAppMocks(page: Page, model: AccessAppModel) {
  return installMswMocks(page, 'access', model);
}
