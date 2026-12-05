import { HttpResponse } from 'msw/http';
import {
  handleCreateRole,
  handleDeleteRole,
  handleGetMe,
  handleListRoles,
  handleListUsers,
  handleUpdateRole,
} from '@/api-client/msw.gen';
import type { AccessAppModel } from '../../../e2e/app/_support/model/access-app-model';
import { withErrorHandling } from './handler-factory';
import { noop, type PersistMswState } from './persistence';

/** The page of access: who the session is, the users and the roles, and the writes on a role. */
export const accessHandlers = (
  model: AccessAppModel,
  persist: PersistMswState = noop,
) => [
  handleGetMe(() => HttpResponse.json(model.getMe())),
  handleListUsers(() =>
    HttpResponse.json({ hasMore: false, items: model.listUsers() }),
  ),
  handleListRoles(() => HttpResponse.json(model.listRoles())),
  handleCreateRole(
    withErrorHandling('Unexpected role mock error', async ({ request }) => {
      const role = model.createRole(await request.json());
      persist();
      return HttpResponse.json(role, { status: 201 });
    }),
  ),
  handleUpdateRole(
    withErrorHandling(
      'Unexpected role mock error',
      async ({ params, request }) => {
        const role = model.updateRole(params.slug, await request.json());
        persist();
        return HttpResponse.json(role);
      },
    ),
  ),
  handleDeleteRole(
    withErrorHandling('Unexpected role mock error', ({ params }) => {
      model.deleteRole(params.slug);
      persist();
      return new HttpResponse(null, { status: 204 });
    }),
  ),
];
