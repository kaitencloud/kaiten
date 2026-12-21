import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Customer } from '@/api-client';
import { handleCreateCustomer } from '@/api-client/msw.gen';
import { useCustomerFormMutations } from './customer-form.mutations';

const { invalidateCustomerQueriesMock, startAttioSyncWatcherMock } = vi.hoisted(
  () => ({
    invalidateCustomerQueriesMock: vi.fn(),
    startAttioSyncWatcherMock: vi.fn(),
  }),
);

let queryClient: QueryClient;

vi.mock('@tanstack/react-router', () => ({
  useRouteContext: () => ({ queryClient }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn() },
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
