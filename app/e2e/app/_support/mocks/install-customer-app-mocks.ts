import type { Page } from '@playwright/test';
import type { CustomerAppModel } from '../model/customer-app-model';
import { installMswMocks, updateMswMocks } from './install-app-mocks';

export function installCustomerAppMocks(page: Page, model: CustomerAppModel) {
  return installMswMocks(page, 'customers', model);
}

/** Replaces what the running page's mocks hold, as a change made elsewhere would. */
export function updateCustomerAppMocks(page: Page, model: CustomerAppModel) {
  return updateMswMocks(page, 'customers', model);
}
