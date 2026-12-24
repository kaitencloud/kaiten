import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Customer } from '@/api-client';
import { handleCreateCustomer } from '@/api-client/msw.gen';
import { StackedFormDialog } from '@/functionals/stacked-form-dialog';
import '@/lib/api/bootstrap';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import { CustomerForm } from './customer-form';
import { useCustomerFormMutations } from './customer-form.mutations';

const { invalidateCustomerQueriesMock, startAttioSyncWatcherMock } = vi.hoisted(
  () => ({
    invalidateCustomerQueriesMock: vi.fn(),
    startAttioSyncWatcherMock: vi.fn(),
  }),
);

let queryClient: QueryClient;

vi.mock('@tanstack/react-router', () => ({
  Link: () => null,
  useNavigate: () => vi.fn(),
  useRouteContext: () => ({ queryClient }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (key: string) => key,
  }),
}));

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

vi.mock('@/domains/customer-management', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@/domains/customer-management')
  >()),
  invalidateCustomerQueries: invalidateCustomerQueriesMock,
}));

vi.mock('@/domains/crm-sync', () => ({
  startAttioSyncWatcher: startAttioSyncWatcherMock,
}));

const baseCustomer: Customer = {
  createdAt: '2026-06-11T12:00:00Z',
  createdBy: { id: 'user-1', name: 'User' },
  externalCustomerId: null,
  id: 'customer-1',
  integrations: {},
  name: 'Acme',
  slug: 'acme',
  updatedAt: '2026-06-11T12:00:00Z',
  updatedBy: { id: 'user-1', name: 'User' },
};

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe('useCustomerFormMutations', () => {
  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        mutations: { retry: false },
        queries: { retry: false },
      },
    });
    invalidateCustomerQueriesMock.mockReset();
    startAttioSyncWatcherMock.mockReset();
    invalidateCustomerQueriesMock.mockResolvedValue(undefined);
    startAttioSyncWatcherMock.mockResolvedValue(undefined);
  });

  it('starts the Attio watcher after creating an unlinked customer', async () => {
    const bodies: unknown[] = [];
    server.use(
      handleCreateCustomer(async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(baseCustomer, { status: 201 });
      }),
    );
    const { result } = renderHook(() => useCustomerFormMutations(), {
      wrapper,
    });

    await act(async () => {
      await result.current.createMutation.mutateAsync({
        body: { name: 'Acme' },
      });
    });

    expect(bodies).toEqual([{ name: 'Acme' }]);
    expect(startAttioSyncWatcherMock).toHaveBeenCalledWith({
      queryClient,
      entityKind: 'customer',
      entitySlug: 'acme',
      integrations: {},
    });
  });
});

describe('CustomerForm', () => {
  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        mutations: { retry: false },
        queries: { retry: false },
      },
    });
    // The token says nothing of scopes: every action is offered.
    queryClient.setQueryData(grantedScopesQueryKey, null);
    invalidateCustomerQueriesMock.mockReset();
    startAttioSyncWatcherMock.mockReset();
    invalidateCustomerQueriesMock.mockResolvedValue(undefined);
    startAttioSyncWatcherMock.mockResolvedValue(undefined);
  });

  it('creates one customer for two submits of the same task', async () => {
    let answer: () => void = () => {};
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const bodies: unknown[] = [];
    server.use(
      handleCreateCustomer(async ({ request }) => {
        bodies.push(await request.json());
        await answered;

        return HttpResponse.json(baseCustomer, { status: 201 });
      }),
    );
    const onSuccess = vi.fn();
    const user = userEvent.setup();
    render(
      <StackedFormDialog onOpenChange={() => {}} open title="New Customer">
        <CustomerForm onSuccess={onSuccess} />
      </StackedFormDialog>,
      { wrapper },
    );
    await user.type(
      screen.getByLabelText(/^Pages.Customers.Mutation.Form.Labels.name/),
      'Acme',
    );
    const button = screen.getByRole('button', {
      name: 'Pages.Customers.Mutation.Form.createButton',
    });
    await waitFor(() => expect(button).toBeEnabled());
    const form = document.getElementById(button.getAttribute('form') ?? '')!;

    // Both before anything is painted: the button cannot have been disabled yet.
    act(() => {
      for (let press = 0; press < 2; press += 1) {
        form.dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true }),
        );
      }
    });
    await waitFor(() => expect(bodies).not.toHaveLength(0));
    // Time for a second request to reach the server before the first is answered.
    await act(() => new Promise((done) => setTimeout(done, 50)));
    answer();

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(bodies).toHaveLength(1);
  });
});
