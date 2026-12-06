import type { Page } from '@playwright/test';
import type { AccessAppModel } from '../model/access-app-model';
import { installMswMocks } from './install-app-mocks';

/** The access page's API: the session's user, the users and the roles (`AccessAppModel`). */
export function installAccessAppMocks(page: Page, model: AccessAppModel) {
  return installMswMocks(page, 'access', model);
}
