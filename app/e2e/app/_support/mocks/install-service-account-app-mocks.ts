import type { Page } from '@playwright/test';
import type { PlainToken } from '@/api-client';
import type { ServiceAccountAppModel } from '../model/service-account-app-model';
import { installMswMocks } from './install-app-mocks';

export function installServiceAccountAppMocks(
  page: Page,
  model: ServiceAccountAppModel,
) {
  return installMswMocks(page, 'serviceAccounts', model);
}

/**
 * Answers `POST /service-accounts/{slug}/tokens`, which the `serviceAccounts` slot does not
 * serve: `token` comes back with the name and the scopes the page sent. Nothing is kept, so
 * the account still lists no token. It wraps `fetch` as `holdRequests` does, so it is
 * installed before `goto`.
 */
export async function answerTokenCreation(page: Page, token: PlainToken) {
  await page.addInitScript((answer) => {
    const original = window.fetch.bind(window);

    window.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const isTokens = /\/api\/service-accounts\/[^/]+\/tokens$/.test(
        new URL(url, location.href).pathname,
      );
      const request = isTokens ? new Request(input, init) : undefined;
      if (request?.method !== 'POST') {
        return original(request ?? input, request ? undefined : init);
      }
      const { name, scopes } = await request.json();
      return Response.json({ ...answer, name, scopes }, { status: 201 });
    };
  }, token);
}
