import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Entitlement } from '@/api-client';
import {
  handleGetEntitlement,
  handleUpdateEntitlement,
} from '@/api-client/msw.gen';
// For its side effect: the REST client then throws an `ApiError`, which carries the
// words of the API's refusal.
import '@/lib/api/bootstrap';
import { getApiErrorMessage } from '@/lib/errors';
import { useSaveEntitlementFields } from '../use-save-entitlement-fields';

const opened = {
  aggregationMethod: 'SUM',
  createdAt: '2026-03-01T09:00:00.000Z',
  description: 'Track API calls',
  displayOrder: 0,
  entitlementGroups: [{ id: 'group-usage', name: 'Usage', slug: 'usage' }],
  icon: 'lucide:zap',
  id: 'entitlement-1',
  name: 'API Calls',
  slug: 'api-calls',
  type: 'NUMBER',
  unitPlural: 'calls',
  unitSingular: 'call',
  updatedAt: '2026-03-01T09:00:00.000Z',
  userFacing: false,
} as Entitlement;

let queryClient: QueryClient;
let stored: Entitlement;
let updates: Array<{ body: unknown; entitlementSlug: string }>;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  stored = opened;
  updates = [];
  server.use(
    handleGetEntitlement(() => HttpResponse.json(stored)),
    handleUpdateEntitlement(async ({ params, request }) => {
      updates.push({
        body: await request.json(),
        entitlementSlug: params.entitlementSlug,
      });

      return new HttpResponse(null, { status: 204 });
    }),
  );
});

// A value of an entitlement edited in place on its page is saved alone, on top of the
// entitlement as the API holds it when the change is sent: the PUT replaces it whole.
describe('saving a field of an entitlement edited in place', () => {
  it('keeps what changed on the server since the page read the entitlement', async () => {
    const { result } = renderHook(() => useSaveEntitlementFields(opened), {
      wrapper,
    });
    // Another tab renamed it, gave it another icon and showed it to customers.
    stored = {
      ...opened,
      icon: 'lucide:cloud',
      name: 'API Requests',
      userFacing: true,
    };

    await act(() => result.current({ description: 'Calls to the public API' }));

    expect(updates).toEqual([
      {
        body: {
          aggregationMethod: 'SUM',
          description: 'Calls to the public API',
          displayOrder: 0,
          groupSlugs: ['usage'],
          icon: 'lucide:cloud',
          name: 'API Requests',
          type: 'NUMBER',
          unitPlural: 'calls',
          unitSingular: 'call',
          userFacing: true,
        },
        entitlementSlug: 'api-calls',
      },
    ]);
  });

  it('says the entitlement is gone when it was deleted meanwhile, and writes nothing', async () => {
    const { result } = renderHook(() => useSaveEntitlementFields(opened), {
      wrapper,
    });
    server.use(
      handleGetEntitlement(() =>
        HttpResponse.json(
          { detail: 'The entitlement does not exist', status: 404 },
          { status: 404 },
        ),
      ),
    );

    const failure = await act(() =>
      result.current({ displayOrder: 3 }).catch((error: unknown) => error),
    );

    expect(getApiErrorMessage(failure)).toBe('The entitlement does not exist');
    expect(updates).toEqual([]);
  });

  it('clears the sale unit of a number together, and keeps its base unit', async () => {
    const withSale = {
      ...opened,
      saleUnitFactor: 100,
      saleUnitPlural: 'packs',
      saleUnitSingular: 'pack',
    } as Entitlement;
    stored = withSale;
    const { result } = renderHook(() => useSaveEntitlementFields(withSale), {
      wrapper,
    });

    await act(() =>
      result.current({
        saleUnitFactor: undefined,
        saleUnitPlural: undefined,
        saleUnitSingular: undefined,
      }),
    );

    expect(updates[0]?.body).toMatchObject({
      unitPlural: 'calls',
      unitSingular: 'call',
    });
    expect(updates[0]?.body).not.toHaveProperty('saleUnitFactor');
    expect(updates[0]?.body).not.toHaveProperty('saleUnitSingular');
  });
});
