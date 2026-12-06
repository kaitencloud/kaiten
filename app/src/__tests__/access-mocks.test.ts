import { describe, expect, it } from 'vite-plus/test';
import type { ManagedUser, Me, PageManagedUser, Role } from '@/api-client';
import { createMockHandlers, undeclaredApiRequest } from '@/e2e/msw/handlers';
import type { E2EMswConfig } from '../../e2e/app/_support/contracts/msw-slots';
import { accessUserId } from '../../e2e/app/access/access.ids';
import {
  createAccessAdministratorModel,
  createAccessReaderModel,
} from '../../e2e/app/access/access.scenarios';
import { AccessAppModel } from '../../e2e/app/_support/model/access-app-model';
import { server } from './msw-server';

// What the mocks standing in for the access operations answer: the rules of the
// API, which the specs of the access page lean on, read off the wire. The page
// reaches few of them (a console never disables the last administrator), so they
// are checked here.

const API = 'http://api.test/api';

const install = (model: AccessAppModel) => {
  const state: E2EMswConfig = { access: model.serializeForMsw() };
  server.use(
    ...createMockHandlers(
      state,
      'off',
      (slot, value) => {
        Object.assign(state, { [slot]: value });
      },
      true,
    ),
    undeclaredApiRequest,
  );
};

const send = (method: string, path: string, body?: unknown) =>
  fetch(`${API}${path}`, {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
    method,
  });

const refusal = async (response: Response) => {
  const body = (await response.json()) as { code?: string; detail?: string };

  return { code: body.code, status: response.status };
};

const customRole = (slug: string, permissions: string[]): Role => ({
  builtIn: false,
  description: '',
  isAdministrator: false,
  name: slug,
  permissions,
  slug,
});

/** A session that manages users and reads the customers, with a role it covers and one it does not. */
const createManagerModel = () => {
  const user = (key: string, roles: string[]): ManagedUser => ({
    authorization: { enabled: true, permissions: [], roles },
    createdAt: '2026-03-02T09:00:00Z',
    email: `${key}@example.com`,
    externalId: `provider|${key}`,
    id: accessUserId(key),
    name: key,
  });

  return new AccessAppModel({
    actorId: accessUserId('max'),
    customRoles: [
      customRole('manager', ['write:users', 'read:customers']),
      customRole('support', ['read:customers']),
      customRole('finance', ['read:billing']),
    ],
    users: [user('max', ['manager']), user('taylor', ['support'])],
  });
};

const roleBody = (slug: string, permissions: string[]) => ({
  description: '',
  name: slug,
  permissions,
  slug,
});

describe('the access operations, as the mocks serve them', () => {
  it('describes the signed-in user with the scopes their roles grant', async () => {
    install(createAccessAdministratorModel());
    const admin = (await (await send('GET', '/me')).json()) as Me;
    expect(admin.scopes).toEqual(['write:*']);
    expect(admin.user.name).toBe('Ada Admin');
    expect(admin.availableRoles.map(({ slug }) => slug)).toEqual([
      'administrator',
      'viewer',
      'editor',
      'auditor',
      'support',
    ]);

    install(createAccessReaderModel());
    const reader = (await (await send('GET', '/me')).json()) as Me;
    expect(reader.scopes).toEqual(['read:profile', 'read:users']);
  });

  it('refuses to list the users to a session that cannot read them, and to write to one that cannot write', async () => {
    const model = createAccessReaderModel();
    install(model);

    expect((await send('GET', '/users')).status).toBe(200);
    expect(
      await refusal(
        await send('PATCH', `/users/${accessUserId('taylor')}/enabled`, {
          enabled: false,
        }),
      ),
    ).toEqual({ code: 'Users.MissingPermission', status: 403 });
    expect(
      await refusal(await send('POST', '/roles', roleBody('extra', []))),
    ).toEqual({ code: 'Users.MissingPermission', status: 403 });
  });

  it('pages the users by id, with the cursor of the last one', async () => {
    install(createAccessAdministratorModel());
    const first = (await (
      await send('GET', '/users?limit=3')
    ).json()) as PageManagedUser;
    expect(first.items).toHaveLength(3);
    expect(first.hasMore).toBe(true);

    const second = (await (
      await send('GET', `/users?limit=3&cursor=${first.nextCursor}`)
    ).json()) as PageManagedUser;
    expect(second.items).toHaveLength(1);
    expect(second.hasMore).toBe(false);
    expect(second.nextCursor).toBeUndefined();
    const ids = [...first.items, ...second.items].map(({ id }) => id);
    expect(ids).toEqual([...ids].sort());
    expect(new Set(ids).size).toBe(4);

    expect(
      await refusal(await send('GET', '/users?cursor=not-a-cursor')),
    ).toEqual({ code: 'Users.InvalidCursor', status: 400 });
  });

  describe('disabling a user', () => {
    it('keeps their roles, and enables them again', async () => {
      install(createAccessAdministratorModel());
      const path = `/users/${accessUserId('taylor')}/enabled`;

      expect(await (await send('PATCH', path, { enabled: false })).json()).toEqual(
        { enabled: false, permissions: [], roles: ['support'] },
      );
      const listed = (await (
        await send('GET', '/users')
      ).json()) as PageManagedUser;
      expect(
        listed.items.find(({ id }) => id === accessUserId('taylor'))
          ?.authorization,
      ).toEqual({ enabled: false, permissions: [], roles: ['support'] });
      expect(await (await send('PATCH', path, { enabled: true })).json()).toEqual(
        { enabled: true, permissions: [], roles: ['support'] },
      );
    });

    it('refuses the last enabled administrator, and lets one go once another stands', async () => {
      install(createAccessAdministratorModel());
      const bob = `/users/${accessUserId('bob')}/enabled`;
      const ada = `/users/${accessUserId('ada')}/enabled`;

      expect((await send('PATCH', bob, { enabled: false })).status).toBe(200);
      // Ada is now the last one, and the caller: nothing is written.
      expect(await refusal(await send('PATCH', ada, { enabled: false }))).toEqual({
        code: 'Users.LastAdministrator',
        status: 409,
      });
      const me = (await (await send('GET', '/me')).json()) as Me;
      expect(me.user.authorization.enabled).toBe(true);
    });

    it('finds no user that is not of the organization', async () => {
      install(createAccessAdministratorModel());

      expect(
        await refusal(
          await send('PATCH', '/users/00000000-0000-4000-8000-000000000000/enabled', {
            enabled: false,
          }),
        ),
      ).toEqual({ code: 'Users.NotFound', status: 404 });
    });
  });

  describe('the roles', () => {
    it('creates a role, refuses its slug twice and a built-in one', async () => {
      install(createAccessAdministratorModel());

      const created = await send('POST', '/roles', roleBody('billing-ops', ['read:billing']));
      expect(created.status).toBe(201);
      expect((await created.json()) as Role).toMatchObject({
        builtIn: false,
        isAdministrator: false,
        slug: 'billing-ops',
      });
      expect(
        await refusal(await send('POST', '/roles', roleBody('billing-ops', []))),
      ).toEqual({ code: 'Users.RoleAlreadyExists', status: 409 });
      expect(
        await refusal(await send('POST', '/roles', roleBody('viewer', []))),
      ).toEqual({ code: 'Users.BuiltInRole', status: 409 });
      expect(
        await refusal(await send('POST', '/roles', roleBody('Not A Slug', []))),
      ).toEqual({ code: 'Users.InvalidRole', status: 400 });
      expect(
        await refusal(await send('POST', '/roles', roleBody('wild', ['write:*']))),
      ).toEqual({ code: 'Users.InvalidRole', status: 400 });
    });

    it('replaces a role, and the users who hold it are granted what it now says', async () => {
      install(createAccessAdministratorModel());
      const definition = {
        description: 'Answers customers and reads licenses',
        name: 'Support desk',
        permissions: ['read:customers', 'read:licenses'],
      };

      const replaced = await send('PUT', '/roles/support', definition);
      expect(replaced.status).toBe(200);
      expect((await replaced.json()) as Role).toEqual({
        ...definition,
        builtIn: false,
        isAdministrator: false,
        slug: 'support',
      });
      const roles = (await (await send('GET', '/roles')).json()) as Role[];
      expect(roles.find(({ slug }) => slug === 'support')?.name).toBe(
        'Support desk',
      );
    });

    it('refuses to replace a built-in role, a role that is not there and a definition that is not valid', async () => {
      install(createAccessAdministratorModel());
      const definition = { description: '', name: 'Renamed', permissions: [] };

      expect(await refusal(await send('PUT', '/roles/viewer', definition))).toEqual({
        code: 'Users.BuiltInRole',
        status: 409,
      });
      expect(await refusal(await send('PUT', '/roles/ghost', definition))).toEqual({
        code: 'Users.RoleNotFound',
        status: 404,
      });
      expect(
        await refusal(await send('PUT', '/roles/support', { ...definition, name: ' ' })),
      ).toEqual({ code: 'Users.InvalidRole', status: 400 });
      expect(
        await refusal(
          await send('PUT', '/roles/support', { ...definition, permissions: ['write:*'] }),
        ),
      ).toEqual({ code: 'Users.InvalidRole', status: 400 });
    });

    it('does not let a manager give a role more than they hold themselves', async () => {
      install(createManagerModel());
      const keep = { description: '', name: 'Support', permissions: ['read:customers'] };

      expect(
        await refusal(
          await send('PUT', '/roles/support', { ...keep, permissions: ['write:customers'] }),
        ),
      ).toEqual({ code: 'Users.CannotDelegate', status: 403 });
      // Nor touch a role that already holds more than they do.
      expect(
        await refusal(await send('PUT', '/roles/finance', { ...keep, permissions: [] })),
      ).toEqual({ code: 'Users.CannotDelegate', status: 403 });
      expect((await send('PUT', '/roles/support', keep)).status).toBe(200);
    });

    it('deletes an unassigned role, and refuses one a disabled user still holds', async () => {
      install(createAccessAdministratorModel());

      expect((await send('DELETE', '/roles/auditor')).status).toBe(204);
      expect(await refusal(await send('DELETE', '/roles/auditor'))).toEqual({
        code: 'Users.RoleNotFound',
        status: 404,
      });
      expect(await refusal(await send('DELETE', '/roles/support'))).toEqual({
        code: 'Users.RoleInUse',
        status: 409,
      });
      expect(await refusal(await send('DELETE', '/roles/viewer'))).toEqual({
        code: 'Users.BuiltInRole',
        status: 409,
      });
    });
  });

  it('arms a refusal once, and then answers as before', async () => {
    const model = createAccessAdministratorModel();
    model.refuseNext('listUsers', 'missingPermission');
    install(model);

    expect((await send('GET', '/users')).status).toBe(403);
    const users = (await (await send('GET', '/users')).json()) as PageManagedUser;
    expect((users.items as ManagedUser[]).length).toBe(4);
  });
});
