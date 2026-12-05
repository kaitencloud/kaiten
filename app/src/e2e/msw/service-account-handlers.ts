import { HttpResponse } from 'msw/http';
import {
  handleCreateServiceAccount,
  handleGetServiceAccount,
  handleGetServiceAccounts,
} from '@/api-client/msw.gen';
import type { ServiceAccountAppModel } from '../../../e2e/app/_support/model/service-account-app-model';
import { withErrorHandling } from './handler-factory';
import { noop, type PersistMswState } from './persistence';

/** The service accounts: the list with their tokens, one account, and the creation of one. */
export const serviceAccountHandlers = (
  model: ServiceAccountAppModel,
  persist: PersistMswState = noop,
) => [
  handleGetServiceAccounts(() =>
    HttpResponse.json({
      hasMore: false,
      items: model.listServiceAccounts(),
    }),
  ),
  handleGetServiceAccount(
    withErrorHandling('Unexpected service account mock error', ({ params }) =>
      HttpResponse.json(model.getServiceAccount(params.serviceAccountSlug)),
    ),
  ),
  handleCreateServiceAccount(
    withErrorHandling(
      'Unexpected service account mock error',
      async ({ request }) => {
        const serviceAccount = model.createServiceAccount(await request.json());
        persist();
        return HttpResponse.json(serviceAccount, { status: 201 });
      },
    ),
  ),
];
