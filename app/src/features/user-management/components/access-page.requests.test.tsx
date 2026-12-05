import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw/http';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { ManagedUser, Me, Role } from '@/api-client';
import {
  handleDeleteRole,
  handleGetMe,
  handleListRoles,
  handleListUsers,
  handleSetUserEnabled,
} from '@/api-client/msw.gen';
// For its side effect: the REST client then throws an `ApiError`, which is
// what `accessErrorMessage` reads the refusal code from.
import '@/lib/api/bootstrap';
import '@/lib/i18n/config';
import { type AccessSearch } from '../access-helpers';
import { refreshAccessQueries } from '../user-management.queries';
import { AccessPage } from './access-page';

const { toastError, toastSuccess } = vi.hoisted(() => ({
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { error: toastError, success: toastSuccess },
}));

const AVAILABLE = ['read:customers', 'write:customers', 'read:users', 'write:users'];

const administrator: Role = {
  builtIn: true,
  description: 'Full access',
  isAdministrator: true,
  name: 'Administrator',
  permissions: ['write:*'],
  slug: 'administrator',
};
const support: Role = {
  builtIn: false,
  description: 'Answers customers',
  isAdministrator: false,
  name: 'Support',
  permissions: ['read:customers'],
  slug: 'support',
};
const viewer: Role = {
  builtIn: false,
  description: 'Reads customers',
  isAdministrator: false,
  name: 'Viewer',
  permissions: ['read:customers'],
  slug: 'viewer',
};

const authorization = (roles: string[], enabled = true) => ({
  enabled,
  permissions: [],
  roles,
});
const person = (
  id: string,
  name: string,
  roles: string[],
  enabled = true,
): ManagedUser => ({
  authorization: authorization(roles, enabled),
  createdAt: '2026-10-22T00:00:00Z',
  email: `${id}@example.com`,
  externalId: `provider|${id}`,
  id,
  name,
});

const actor = person('actor', 'Ada Admin', ['administrator']);
const taylor = person('taylor', 'Taylor Target', ['support']);

const problem = (status: number, code: string, detail: string) =>
  HttpResponse.json(
    { code, detail, status, title: 'Conflict' },
    {
      headers: { 'Content-Type': 'application/problem+json' },
      status,
    },
  );

type World = { roles: Role[]; scopes: string[]; users: ManagedUser[] };

/** What the API holds for the page: the session's own access, the users and the roles. */
function serve(world: World) {
  const me = (): Me => ({
    availablePermissions: AVAILABLE,
    availableRoles: world.roles,
    organizationId: 'org-1',
    scopes: world.scopes,
    user: world.users.find((user) => user.id === 'actor') ?? actor,
  });
  server.use(
    handleGetMe(() => HttpResponse.json(me())),
    handleListUsers(() =>
      HttpResponse.json({ hasMore: false, items: world.users }),
    ),
    handleListRoles(() => HttpResponse.json(world.roles)),
  );
}

/**
 * The page as the route holds it: the search lives in the page that renders it, and leaving an
 * editor drops the parameter that opened it. `onClose` sees each time the page asks to leave.
 */
function Route({
  initial,
  onClose,
}: {
  initial: AccessSearch;
  onClose?: () => void;
}) {
  const [search, setSearch] = useState(initial);
  function closeEditor() {
    onClose?.();
    setSearch((current) => ({
      ...current,
      createRole: undefined,
      manageRole: undefined,
      manageUser: undefined,
    }));
  }
  return (
    <AccessPage
      search={search}
      onCloseEditor={closeEditor}
      onSearchChange={setSearch}
    />
  );
}

function renderPage(
  initial: AccessSearch = { tab: 'users' },
  onClose?: () => void,
) {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  return {
    ...render(
      <QueryClientProvider client={queryClient}>
        <Route initial={initial} onClose={onClose} />
      </QueryClientProvider>,
    ),
    queryClient,
  };
}

const rowOf = (name: string) =>
  screen.getByText(name, { selector: 'div' }).closest('tr') as HTMLElement;

describe('access page requests', () => {
  beforeEach(() => {
    toastError.mockReset();
    toastSuccess.mockReset();
  });

  describe('disabling a user', () => {
    it('sends the disablement once confirmed, then shows the user disabled', async () => {
      const world: World = {
        roles: [administrator, support],
        scopes: ['write:*'],
        users: [actor, taylor],
      };
      serve(world);
      const requests: Array<{ body: unknown; id: string }> = [];
      server.use(
        handleSetUserEnabled(async ({ params, request }) => {
          const body = (await request.json()) as { enabled: boolean };
          requests.push({ body, id: params.id });
          world.users = world.users.map((user) =>
            user.id === params.id
              ? { ...user, authorization: authorization(user.authorization.roles, body.enabled) }
              : user,
          );
          return HttpResponse.json(world.users.find((user) => user.id === params.id)!);
        }),
      );
      const user = userEvent.setup();
      renderPage();

      await user.click(
        await screen.findByRole('button', { name: 'Manage Taylor Target' }),
      );
      await user.click(await screen.findByRole('button', { name: 'Disable user' }));

      // Nothing is sent until the confirmation is accepted.
      const dialog = await screen.findByRole('alertdialog');
      expect(dialog).toHaveTextContent(/Taylor Target will lose access immediately/);
      expect(requests).toEqual([]);

      await user.click(within(dialog).getByRole('button', { name: 'Disable user' }));

      await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Access updated'));
      expect(requests).toEqual([{ body: { enabled: false }, id: 'taylor' }]);
      await waitFor(() =>
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
      );
      // The editor stays open, and now offers the way back; the list behind it
      // was read again.
      expect(
        await screen.findByRole('button', { name: 'Re-enable user' }),
      ).toBeVisible();
      await waitFor(() =>
        expect(within(rowOf('Taylor Target')).getByText('Disabled')).toBeVisible(),
      );
    });

    it('cannot disable the signed-in user', async () => {
      serve({
        roles: [administrator, support],
        scopes: ['write:*'],
        users: [actor, taylor],
      });
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole('button', { name: 'Manage Ada Admin' }));

      expect(await screen.findByRole('button', { name: 'Disable user' })).toBeDisabled();
    });

    it('shows the refusal of the last administrator and keeps the editor open', async () => {
      // The page was read while two administrators were enabled; the other one
      // was disabled elsewhere since, so the API now refuses.
      serve({
        roles: [administrator, support],
        scopes: ['write:*'],
        users: [actor, person('boss', 'Bob Boss', ['administrator'])],
      });
      let attempts = 0;
      server.use(
        handleSetUserEnabled(() => {
          attempts += 1;
          return problem(
            409,
            'Users.LastAdministrator',
            'The last administrator cannot be demoted or disabled',
          );
        }),
      );
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole('button', { name: 'Manage Bob Boss' }));
      await user.click(await screen.findByRole('button', { name: 'Disable user' }));
      const dialog = await screen.findByRole('alertdialog');
      await user.click(within(dialog).getByRole('button', { name: 'Disable user' }));

      // The wording of the console, not the API's detail.
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        'The last administrator cannot be disabled or lose the Administrator role. Assign another administrator first.',
      );
      expect(attempts).toBe(1);
      expect(toastSuccess).not.toHaveBeenCalled();
      // Still on the confirmation, and the editor behind it is still the user's.
      expect(screen.getByRole('alertdialog')).toBe(dialog);
      expect(screen.getByText('Bob Boss', { selector: '[data-slot="sheet-title"]' })).toBeVisible();
      expect(within(rowOf('Bob Boss')).getByText('Enabled')).toBeVisible();

      // The dialog can be left, and the user is still enabled.
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await waitFor(() =>
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
      );
      expect(screen.getByRole('button', { name: 'Disable user' })).toBeEnabled();
    });
  });

  describe('deleting a role', () => {
    it('sends the deletion once confirmed, closes the editor and drops the role from the list', async () => {
      const world: World = {
        roles: [administrator, support, viewer],
        scopes: ['write:*'],
        users: [actor, taylor],
      };
      serve(world);
      const requests: string[] = [];
      server.use(
        handleDeleteRole(({ params }) => {
          requests.push(params.slug);
          world.roles = world.roles.filter((role) => role.slug !== params.slug);
          return new HttpResponse(null, { status: 204 });
        }),
      );
      const user = userEvent.setup();
      renderPage({ tab: 'roles' });

      await user.click(await screen.findByRole('button', { name: 'Manage role Viewer' }));
      const editor = await screen.findByRole('dialog');
      await user.click(within(editor).getByRole('button', { name: 'Delete role' }));

      const confirmation = await screen.findByRole('alertdialog');
      expect(confirmation).toHaveTextContent('Delete this role?');
      expect(requests).toEqual([]);
      await user.click(within(confirmation).getByRole('button', { name: 'Delete role' }));

      await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Role deleted'));
      expect(requests).toEqual(['viewer']);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: 'Manage role Viewer' })).not.toBeInTheDocument(),
      );
      expect(screen.getByRole('button', { name: 'Manage role Support' })).toBeVisible();
    });

    it('cannot delete a role that is assigned to a user', async () => {
      serve({
        roles: [administrator, support],
        scopes: ['write:*'],
        users: [actor, taylor],
      });
      const user = userEvent.setup();
      renderPage({ tab: 'roles' });

      await user.click(await screen.findByRole('button', { name: 'Manage role Support' }));

      expect(
        await within(await screen.findByRole('dialog')).findByRole('button', {
          name: 'Delete role',
        }),
      ).toBeDisabled();
    });

    it('shows the refusal of a role that was assigned meanwhile and keeps the editor open', async () => {
      // The role had no user when the page read it; someone assigned it since.
      serve({
        roles: [administrator, support, viewer],
        scopes: ['write:*'],
        users: [actor, taylor],
      });
      server.use(
        handleDeleteRole(() =>
          problem(409, 'Users.RoleInUse', 'The role is still assigned'),
        ),
      );
      const user = userEvent.setup();
      renderPage({ tab: 'roles' });

      await user.click(await screen.findByRole('button', { name: 'Manage role Viewer' }));
      const editor = await screen.findByRole('dialog');
      await user.click(within(editor).getByRole('button', { name: 'Delete role' }));
      const confirmation = await screen.findByRole('alertdialog');
      await user.click(within(confirmation).getByRole('button', { name: 'Delete role' }));

      expect(await within(confirmation).findByRole('alert')).toHaveTextContent(
        'This role is still assigned to users. Remove those assignments before deleting it.',
      );
      expect(toastSuccess).not.toHaveBeenCalled();
      expect(editor).toBeInTheDocument();
      expect(within(editor).getByDisplayValue('Viewer')).toBeInTheDocument();
    });
  });
  describe('what the session may change', () => {
    const manager = person('actor', 'Max Manager', ['custom']);
    const boss = person('boss', 'Bob Boss', ['administrator']);

    it('gives a directory reader the lists and no way to change them', async () => {
      serve({
        roles: [administrator, support],
        scopes: ['read:users'],
        users: [manager, taylor],
      });
      const user = userEvent.setup();
      renderPage();

      const open = await screen.findByRole('button', { name: 'Manage Taylor Target' });
      expect(open).toHaveTextContent('View');
      await user.click(open);

      const editor = await screen.findByRole('dialog');
      expect(await within(editor).findByText('taylor@example.com')).toBeVisible();
      for (const name of ['Save profile', 'Save access', 'Disable user', 'Re-enable user']) {
        expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
      }
      await user.click(screen.getByRole('button', { name: 'Close' }));
      await user.click(screen.getByRole('tab', { name: /Roles/ }));
      expect(await screen.findByRole('button', { name: 'Manage role Support' })).toHaveTextContent('View');
      expect(screen.queryByRole('button', { name: 'Create role' })).not.toBeInTheDocument();
    });

    it('lets a manager change a user whose access they hold themselves', async () => {
      serve({
        roles: [administrator, support],
        scopes: ['write:users', 'read:customers'],
        users: [manager, taylor],
      });
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole('button', { name: 'Manage Taylor Target' }));

      expect(await screen.findByRole('button', { name: 'Disable user' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Save profile' })).toBeVisible();
      expect(screen.getByRole('button', { name: 'Save access' })).toBeVisible();
    });

    it('cannot grant Administrator without holding it', async () => {
      serve({
        roles: [administrator, support],
        scopes: ['write:users', 'read:customers'],
        users: [manager, taylor],
      });
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole('button', { name: 'Manage Taylor Target' }));

      expect(await screen.findByRole('checkbox', { name: /Administrator/ })).toBeDisabled();
      expect(
        screen.queryByRole('button', { name: 'Grant administrator access' }),
      ).not.toBeInTheDocument();
    });

    it('keeps a disabled administrator read-only for a manager who is not one', async () => {
      serve({
        roles: [administrator, support],
        scopes: ['write:users', 'read:customers'],
        users: [manager, person('eve', 'Eve Admin', ['administrator'], false)],
      });
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole('button', { name: 'Manage Eve Admin' }));

      const editor = await screen.findByRole('dialog');
      expect(await within(editor).findByText('eve@example.com')).toBeVisible();
      for (const name of ['Save profile', 'Save access', 'Disable user', 'Re-enable user']) {
        expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
      }
    });

    it('keeps a role read-only when it is assigned to someone above the manager', async () => {
      serve({
        roles: [administrator, support],
        scopes: ['write:users', 'read:customers'],
        users: [manager, person('bob', 'Bob Boss', ['administrator', 'support'])],
      });
      const user = userEvent.setup();
      renderPage({ tab: 'roles' });

      await user.click(await screen.findByRole('button', { name: 'Manage role Support' }));

      const editor = await screen.findByRole('dialog');
      expect(editor).toHaveTextContent(/Read-only/);
      expect(within(editor).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
      expect(within(editor).queryByRole('button', { name: 'Delete role' })).not.toBeInTheDocument();
    });

    it('keeps a role read-only when it grants more than the manager holds', async () => {
      serve({
        roles: [administrator, { ...support, permissions: ['write:customers'] }],
        scopes: ['write:users', 'read:customers'],
        users: [manager],
      });
      const user = userEvent.setup();
      renderPage({ tab: 'roles' });

      await user.click(await screen.findByRole('button', { name: 'Manage role Support' }));

      const editor = await screen.findByRole('dialog');
      expect(editor).toHaveTextContent(/Read-only/);
      expect(within(editor).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    });

    it('takes the write controls away when the grants of the session shrink while the page is open', async () => {
      const world: World = {
        roles: [administrator, support],
        scopes: ['write:users', 'read:customers'],
        users: [manager, taylor],
      };
      serve(world);
      const user = userEvent.setup();
      const { queryClient } = renderPage();

      await user.click(await screen.findByRole('button', { name: 'Manage Taylor Target' }));
      const writeControls = ['Save profile', 'Save access', 'Disable user'];
      for (const name of writeControls) {
        expect(await screen.findByRole('button', { name })).toBeVisible();
      }

      // The write grant is revoked behind the page; it reads the session's access again the way
      // it does after any change to access.
      world.scopes = ['read:users'];
      await act(() => refreshAccessQueries(queryClient));

      await waitFor(() => {
        for (const name of writeControls) {
          expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
        }
      });
      // The editor itself stays open, on the same user, to read.
      const editor = screen.getByRole('dialog');
      expect(within(editor).getByText('taylor@example.com')).toBeVisible();
    });

    it('lets a manager create a role', async () => {
      serve({
        roles: [administrator],
        scopes: ['write:users', 'read:customers'],
        users: [manager, boss],
      });
      renderPage({ tab: 'roles' });

      expect(await screen.findByRole('button', { name: 'Create role' })).toBeEnabled();
    });
  });

  describe('leaving an editor', () => {
    const onClose = vi.fn();

    beforeEach(() => {
      onClose.mockReset();
      serve({
        roles: [administrator, support],
        scopes: ['write:users', 'read:customers'],
        users: [actor, taylor],
      });
    });

    it('asks the route to leave once when the editor of a user is closed', async () => {
      const user = userEvent.setup();
      renderPage({ manageUser: 'taylor', tab: 'users' }, onClose);

      expect(
        await screen.findByText('Taylor Target', {
          selector: '[data-slot="sheet-title"]',
        }),
      ).toBeVisible();
      await user.click(screen.getByRole('button', { name: 'Close' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('asks the route to leave once when the editor of a role is closed', async () => {
      const user = userEvent.setup();
      renderPage({ manageRole: 'support', tab: 'roles' }, onClose);

      const editor = await screen.findByRole('dialog');
      expect(within(editor).getByDisplayValue('Support')).toBeVisible();
      await user.click(within(editor).getByRole('button', { name: 'Cancel' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('asks the route to leave once when the editor that creates a role is closed', async () => {
      const user = userEvent.setup();
      renderPage({ createRole: true, tab: 'roles' }, onClose);

      const editor = await screen.findByRole('dialog', { name: 'Create role' });
      await user.click(within(editor).getByRole('button', { name: 'Cancel' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('asks the route to leave once when the notice of a user that does not exist is closed', async () => {
      const user = userEvent.setup();
      renderPage({ manageUser: 'nobody', tab: 'users' }, onClose);

      const notice = await screen.findByRole('alert');
      expect(notice).toHaveTextContent('This user or role no longer exists');
      await user.click(within(notice).getByRole('button', { name: 'Close' }));

      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
