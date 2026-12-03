import { HttpResponse } from 'msw/http';
import {
  handleCreateRole,
  handleDeleteRole,
  handleGetMe,
  handleListRoles,
  handleListUsers,
  handleSetUserEnabled,
  handleUpdateRole,
} from '@/api-client/msw.gen';
import type { AccessAppModel } from '../../../e2e/app/_support/model/access-app-model';
import { withErrorHandling } from './handler-factory';
import { noop, type PersistMswState } from './persistence';

const FAILURE = 'Unexpected access mock error';

/**
 * The access operations of the Core API over the `access` model: who the session
 * is, the users and the roles, disabling a user, creating, replacing and deleting
 * a role. A write, and any refusal, is persisted: a refusal armed on the model is
 * spent by the call that met it, and the state must survive a reload of the page.
 */
export const accessHandlers = (
  model: AccessAppModel,
  persist: PersistMswState = noop,
) => [
  handleGetMe(
    withErrorHandling(
      FAILURE,
      () => {
        const me = model.getMe();
        persist();
        return HttpResponse.json(me);
      },
      persist,
    ),
  ),
  handleListUsers(
    withErrorHandling(
      FAILURE,
      ({ request }) => {
        const query = new URL(request.url).searchParams;
        const limit = query.get('limit');
        const page = model.listUsers({
          cursor: query.get('cursor'),
          limit: limit === null ? null : Number(limit),
        });
        persist();
        return HttpResponse.json(page);
      },
      persist,
    ),
  ),
  handleListRoles(
    withErrorHandling(
      FAILURE,
      () => {
        const roles = model.listRoles();
        persist();
        return HttpResponse.json(roles);
      },
      persist,
    ),
  ),
  handleCreateRole(
    withErrorHandling(
      FAILURE,
      async ({ request }) => {
        const role = model.createRole(await request.json());
        persist();
        return HttpResponse.json(role, { status: 201 });
      },
      persist,
    ),
  ),
  handleUpdateRole(
    withErrorHandling(
      FAILURE,
      async ({ params, request }) => {
        const role = model.updateRole(params.slug, await request.json());
        persist();
        return HttpResponse.json(role);
      },
      persist,
    ),
  ),
  handleDeleteRole(
    withErrorHandling(
      FAILURE,
      ({ params }) => {
        model.deleteRole(params.slug);
        persist();
        return new HttpResponse(null, { status: 204 });
      },
      persist,
    ),
  ),
  handleSetUserEnabled(
    withErrorHandling(
      FAILURE,
      async ({ params, request }) => {
        const { enabled } = await request.json();
        const authorization = model.setUserEnabled(params.id, enabled);
        persist();
        return HttpResponse.json(authorization);
      },
      persist,
    ),
  ),
];
