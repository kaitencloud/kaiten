import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Customer } from '@/api-client';
import { handleGetCustomer, handleUpdateCustomer } from '@/api-client/msw.gen';
import { ATTIO_CONNECTOR_NAME } from '@/domains/crm-sync';
import { useSaveCustomerFields } from '../use-save-customer-fields';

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

vi.mock('@/domains/customer-management', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@/domains/customer-management')
  >()),
  invalidateCustomerQueries: invalidateCustomerQueriesMock,
}));

vi.mock('@/domains/crm-sync', () => ({
  ATTIO_CONNECTOR_NAME: 'kaiten.integration.crm.attio',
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

type Update = { customerSlug: string; body: unknown };

function serveCustomer(stored: Customer, updates: Update[]) {
  server.use(
    handleGetCustomer(() => HttpResponse.json(stored)),
    handleUpdateCustomer(async ({ params, request }) => {
      updates.push({
        customerSlug: params.customerSlug,
        body: await request.json(),
      });
      // No Content: the answer carries no customer to read the state from.
      return new HttpResponse(null, { status: 204 });
    }),
  );
}

describe('useSaveCustomerFields', () => {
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

  it('sends the customer as it stands with the one field changed, then watches the CRM sync', async () => {
    const updates: Update[] = [];
    const customer: Customer = {
      ...baseCustomer,
      domain: 'acme.com',
      integrations: {
        [ATTIO_CONNECTOR_NAME]: {
          external_id: 'attio-company-1',
          metadata: {},
          synced_at: '2026-06-11T12:05:00Z',
        },
      },
    };
    serveCustomer(customer, updates);
    const { result } = renderHook(() => useSaveCustomerFields(customer), {
      wrapper,
    });

    await act(() => result.current({ domain: 'acme.io' }));

    expect(updates).toEqual([
      {
        customerSlug: 'acme',
        body: { billingEmail: '', domain: 'acme.io', name: 'Acme' },
      },
    ]);
    expect(startAttioSyncWatcherMock.mock.invocationCallOrder[0]).toBeLessThan(
      invalidateCustomerQueriesMock.mock.invocationCallOrder[0]!,
    );
    expect(startAttioSyncWatcherMock).toHaveBeenCalledWith({
      queryClient,
      entityKind: 'customer',
      entitySlug: 'acme',
      integrations: customer.integrations,
      watchForChange: true,
    });
    expect(invalidateCustomerQueriesMock).toHaveBeenCalledWith(
      queryClient,
      'acme',
    );
  });

  it('keeps what changed on the server since the page read the customer', async () => {
    const updates: Update[] = [];
    // Someone else renamed the customer and set a billing e-mail meanwhile.
    serveCustomer(
      {
        ...baseCustomer,
        billingEmail: 'billing@acme.com',
        name: 'Acme Corp',
      },
      updates,
    );
    const { result } = renderHook(() => useSaveCustomerFields(baseCustomer), {
      wrapper,
    });

    await act(() => result.current({ externalCustomerId: 'crm-42' }));

    expect(updates).toEqual([
      {
        customerSlug: 'acme',
        body: {
          billingEmail: 'billing@acme.com',
          externalCustomerId: 'crm-42',
          name: 'Acme Corp',
        },
      },
    ]);
  });

  it('removes a field cleared in place', async () => {
    const updates: Update[] = [];
    const customer = { ...baseCustomer, domain: 'acme.com' };
    serveCustomer(customer, updates);
    const { result } = renderHook(() => useSaveCustomerFields(customer), {
      wrapper,
    });

    await act(() => result.current({ domain: undefined }));

    expect(updates).toEqual([
      { customerSlug: 'acme', body: { billingEmail: '', name: 'Acme' } },
    ]);
  });

  it('writes nothing for a customer deleted since the page read it', async () => {
    const updates: Update[] = [];
    server.use(
      handleGetCustomer(() =>
        HttpResponse.json(
          { code: 'Customer.NotFound', detail: 'The customer does not exist' },
          { status: 404 },
        ),
      ),
      handleUpdateCustomer(async ({ params, request }) => {
        updates.push({
          customerSlug: params.customerSlug,
          body: await request.json(),
        });
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { result } = renderHook(() => useSaveCustomerFields(baseCustomer), {
      wrapper,
    });

    await expect(
      act(() => result.current({ name: 'Acme updated' })),
    ).rejects.toBeDefined();
    expect(updates).toEqual([]);
    expect(invalidateCustomerQueriesMock).not.toHaveBeenCalled();
  });
});
