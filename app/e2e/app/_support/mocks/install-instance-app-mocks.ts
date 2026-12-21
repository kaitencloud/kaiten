import type { Page } from '@playwright/test';
import type { InstanceAppModel } from '../model/instance-app-model';
import { installMswMocks, updateMswMocks } from './install-app-mocks';

export function installInstanceAppMocks(page: Page, model: InstanceAppModel) {
  return installMswMocks(page, 'instances', model);
}

/** Replaces what the running page's mocks hold, as a change made elsewhere would. */
export function updateInstanceAppMocks(page: Page, model: InstanceAppModel) {
  return updateMswMocks(page, 'instances', model);
}
