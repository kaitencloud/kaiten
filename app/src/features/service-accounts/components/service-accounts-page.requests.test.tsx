import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw/http';
import { Suspense } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { ServiceAccount, Token } from '@/api-client';
import {
  handleCreateServiceAccount,
  handleDeleteServiceAccountToken,
  handleGetServiceAccounts,
} from '@/api-client/msw.gen';
// For its side effect: the REST client then throws an `ApiError`, the status
// and the problem of a refusal, which is what the hooks report from.
import '@/lib/api/bootstrap';
import '@/lib/i18n/config';
import { ServiceAccountCreateDialog } from './service-account-create-dialog';
import { ServiceAccountsPageContent } from './service-accounts-page-content';

const { toastError, toastSuccess } = vi.hoisted(() => ({
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { error: toastError, success: toastSuccess },
}));

// The page navigates to the token form; it has no router to do it with here.
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => vi.fn(),
}));

const creator = { id: 'user-1', name: 'Alice Owner' };
const token = (slug: string, name: string): Token => ({
  createdAt: '2026-09-19T10:00:00.000Z',
  createdBy: creator,
  id: `id-${slug}`,
  name,
  scopes: ['read:customers'],
  serviceAccountId: 'sa-1',
  slug,
});

const refusal = (detail: string) =>
  HttpResponse.json(
    { code: 'Auth.MissingScope', detail, status: 403, title: 'Forbidden' },
    {
      headers: { 'Content-Type': 'application/problem+json' },
      status: 403,
    },
  );

/** What the API holds: the accounts, which embed their tokens. */
function serveAccounts(accounts: ServiceAccount[]) {
  const reads = { count: 0 };
  server.use(
    handleGetServiceAccounts(() => {
      reads.count += 1;
      return HttpResponse.json({ hasMore: false, items: accounts });
    }),
  );
  return reads;
}

function renderPage(children?: React.ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <Suspense fallback="loading">
        <ServiceAccountsPageContent>{children}</ServiceAccountsPageContent>
      </Suspense>
    </QueryClientProvider>,
  );
}

async function openAccount(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /SDK automation/ }));
}

describe('service accounts page requests', () => {
  beforeEach(() => {
    toastError.mockReset();
    toastSuccess.mockReset();
  });

  describe('revoking a token', () => {
    const accounts = (): ServiceAccount[] => [
      {
        createdAt: '2026-09-19T10:00:00.000Z',
        id: 'sa-1',
        name: 'SDK automation',
        slug: 'sdk',
        tokens: [token('ci', 'CI pipeline'), token('prod', 'Production SDK')],
      },
    ];

    it('asks first, sends the revocation, then shows the token revoked', async () => {
      const world = accounts();
      const reads = serveAccounts(world);
      const requests: Array<{ serviceAccountSlug: string; tokenSlug: string }> = [];
      server.use(
        handleDeleteServiceAccountToken(({ params }) => {
          requests.push({
            serviceAccountSlug: params.serviceAccountSlug,
            tokenSlug: params.tokenSlug,
          });
          world[0] = {
            ...world[0],
            tokens: world[0].tokens!.map((item) =>
              item.slug === params.tokenSlug
                ? {
                    ...item,
                    revokedAt: '2026-12-05T09:00:00.000Z',
                    revokedBy: { id: 'user-2', name: 'Rita Revoker' },
                  }
                : item,
            ),
          };
          return new HttpResponse(null, { status: 204 });
        }),
      );
      const user = userEvent.setup();
      renderPage();
      await openAccount(user);

      const row = screen.getByText('CI pipeline').closest('[data-slot="card"]') as HTMLElement;
      await user.click(within(row).getByRole('button', { name: 'Revoke' }));

      // The confirmation names the token, and nothing is sent before it is accepted.
      const dialog = await screen.findByRole('alertdialog');
      expect(dialog).toHaveTextContent('revoke the token "CI pipeline"');
      expect(requests).toEqual([]);
      await user.click(within(dialog).getByRole('button', { name: 'Revoke' }));

      await waitFor(() =>
        expect(toastSuccess).toHaveBeenCalledWith('Token revoked successfully'),
      );
      expect(requests).toEqual([{ serviceAccountSlug: 'sdk', tokenSlug: 'ci' }]);

      // The accounts were read again: the token leaves the active ones...
      await waitFor(() => expect(reads.count).toBe(2));
      await waitFor(() =>
        expect(screen.queryByText('CI pipeline')).not.toBeInTheDocument(),
      );
      expect(screen.getByText('Production SDK')).toBeVisible();

      // ...and shows revoked, with who did it, and no way to revoke it again.
      await user.click(screen.getByRole('button', { name: /^Revoked \(1\)/ }));
      const revoked = (await screen.findByText('CI pipeline')).closest(
        '[data-slot="card"]',
      ) as HTMLElement;
      // The badge, and the label of the line that says who revoked it.
      expect(within(revoked).getAllByText('Revoked')).toHaveLength(2);
      expect(within(revoked).getByText('Rita Revoker')).toBeVisible();
      expect(within(revoked).queryByRole('button', { name: 'Revoke' })).not.toBeInTheDocument();
    });

    it('reports a refusal and leaves the token as it was', async () => {
      const reads = serveAccounts(accounts());
      server.use(
        handleDeleteServiceAccountToken(() =>
          refusal('missing required scope: write:tokens'),
        ),
      );
      const user = userEvent.setup();
      renderPage();
      await openAccount(user);

      const row = screen.getByText('CI pipeline').closest('[data-slot="card"]') as HTMLElement;
      await user.click(within(row).getByRole('button', { name: 'Revoke' }));
      await user.click(
        within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Revoke' }),
      );

      await waitFor(() =>
        expect(toastError).toHaveBeenCalledWith('missing required scope: write:tokens'),
      );
      expect(toastSuccess).not.toHaveBeenCalled();
      // Nothing was refreshed, and the token can still be revoked.
      expect(reads.count).toBe(1);
      expect(screen.getByText('CI pipeline')).toBeVisible();
      const same = screen.getByText('CI pipeline').closest('[data-slot="card"]') as HTMLElement;
      expect(within(same).queryByText('Revoked')).not.toBeInTheDocument();
      expect(within(same).getByRole('button', { name: 'Revoke' })).toBeEnabled();
    });
  });

  describe('creating a service account', () => {
    it('sends the name, then lists the new account', async () => {
      const world: ServiceAccount[] = [];
      const reads = serveAccounts(world);
      const bodies: unknown[] = [];
      server.use(
        handleCreateServiceAccount(async ({ request }) => {
          const body = (await request.json()) as { name: string };
          bodies.push(body);
          const created: ServiceAccount = {
            createdAt: '2026-12-05T09:00:00.000Z',
            id: 'sa-9',
            name: body.name,
            slug: 'edge-gateway',
            tokens: [],
          };
          world.push(created);
          return HttpResponse.json(created, { status: 201 });
        }),
      );
      const onOpenChange = vi.fn();
      const user = userEvent.setup();
      renderPage(<ServiceAccountCreateDialog open onOpenChange={onOpenChange} />);

      await user.type(await screen.findByRole('textbox', { name: /Name/ }), 'Edge gateway');
      await user.click(screen.getByRole('button', { name: 'Create' }));

      await waitFor(() => expect(bodies).toEqual([{ name: 'Edge gateway' }]));
      expect(onOpenChange).toHaveBeenCalledWith(false);
      await waitFor(() => expect(reads.count).toBe(2));
      expect(await screen.findByText('Edge gateway')).toBeVisible();
    });

    it('reports a refusal and lists nothing new', async () => {
      const reads = serveAccounts([]);
      server.use(
        handleCreateServiceAccount(() =>
          refusal('missing required scope: write:tokens'),
        ),
      );
      const user = userEvent.setup();
      renderPage(<ServiceAccountCreateDialog open onOpenChange={vi.fn()} />);

      await user.type(await screen.findByRole('textbox', { name: /Name/ }), 'Edge gateway');
      await user.click(screen.getByRole('button', { name: 'Create' }));

      await waitFor(() =>
        expect(toastError).toHaveBeenCalledWith('missing required scope: write:tokens'),
      );
      expect(reads.count).toBe(1);
      expect(screen.queryByText('Edge gateway', { selector: '.font-semibold' })).not.toBeInTheDocument();
    });
  });
});
