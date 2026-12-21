import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Entitlement } from '@/api-client';
import {
  handleGetEntitlement,
  handleListEntitlements,
  handleUpdateEntitlement,
} from '@/api-client/msw.gen';
// For its side effect: the REST client then throws an `ApiError`, which carries the
// words of the API's refusal.
import '@/lib/api/bootstrap';
import { useEntitlementSourcesForm } from '../use-entitlement-sources-form';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const captured = vi.hoisted(() => ({ options: null as never as any }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/hooks/form', () => ({
  useAppForm: (options: unknown) => {
    captured.options = options;

    return { handleSubmit: vi.fn() };
  },
}));

const credits = {
  aggregationMethod: 'SUM',
  createdAt: '2026-03-01T09:00:00.000Z',
  description: 'The credits a customer reads',
  displayOrder: 0,
  id: 'entitlement-credits',
  limitScope: 'INSTANCE',
  name: 'Credits',
  slug: 'credits',
  sources: [
    { entitlementSlug: 'ai-credits', weight: '0.6' },
    { entitlementSlug: 'firecrawl-credits', weight: '0.4' },
  ],
  type: 'NUMBER',
  updatedAt: '2026-03-01T09:00:00.000Z',
  usageSource: 'COMBINED_USAGE',
  userFacing: true,
} as Entitlement;

const sources = [
  { entitlementSlug: 'firecrawl-credits', weight: '0.50' },
  { entitlementSlug: 'ai-credits', weight: '0.5' },
];

let queryClient: QueryClient;
let stored: Entitlement;
let updates: unknown[];
const onSaved = vi.fn();

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

const submit = (formApi: object = {}) =>
  act(() =>
    captured.options.onSubmit({
      formApi,
      value: { ...captured.options.defaultValues, sources },
    }),
  );

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  toast.error.mockReset();
  toast.success.mockReset();
  onSaved.mockReset();
  stored = credits;
  updates = [];
  server.use(
    handleGetEntitlement(() => HttpResponse.json(stored)),
    // Saving the sources re-values what every instance reads: the usage is read again.
    handleListEntitlements({ body: { hasMore: false, items: [] } }),
    handleUpdateEntitlement(async ({ request }) => {
      updates.push(await request.json());

      return new HttpResponse(null, { status: 204 });
    }),
  );
});

// The sources of a combined entitlement are a list, edited in a dialog of their own.
describe('the form that edits the sources of a combined entitlement', () => {
  it('opens on the sources as the API wrote them back', () => {
    renderHook(() => useEntitlementSourcesForm(credits, onSaved), { wrapper });

    expect(captured.options.defaultValues).toEqual({
      sources: [
        { entitlementSlug: 'ai-credits', weight: '0.6' },
        { entitlementSlug: 'firecrawl-credits', weight: '0.4' },
      ],
    });
  });

  it('sends the sources alone on top of the entitlement as the API holds it now', async () => {
    renderHook(() => useEntitlementSourcesForm(credits, onSaved), { wrapper });
    // Another tab renamed it meanwhile.
    stored = { ...credits, name: 'Credits read', userFacing: false };

    await submit();

    expect(updates).toEqual([
      {
        aggregationMethod: 'SUM',
        description: 'The credits a customer reads',
        displayOrder: 0,
        groupSlugs: [],
        limitScope: 'INSTANCE',
        name: 'Credits read',
        sources: [
          { entitlementSlug: 'firecrawl-credits', weight: '0.5' },
          { entitlementSlug: 'ai-credits', weight: '0.5' },
        ],
        type: 'NUMBER',
        usageSource: 'COMBINED_USAGE',
        userFacing: false,
      },
    ]);
    expect(toast.success).toHaveBeenCalledWith(
      'Pages.Entitlements.Mutation.Form.updateSuccess',
    );
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('says the entitlement is gone when it was deleted meanwhile, and writes nothing', async () => {
    renderHook(() => useEntitlementSourcesForm(credits, onSaved), { wrapper });
    server.use(
      handleGetEntitlement(() =>
        HttpResponse.json(
          { detail: 'The entitlement does not exist', status: 404 },
          { status: 404 },
        ),
      ),
    );

    await submit();

    expect(updates).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith('The entitlement does not exist');
    expect(onSaved).not.toHaveBeenCalled();
  });

  // A refusal about what the person chose is shown on the sources, in the words of the console,
  // and not in a toast with the English of the API.
  it.each([
    ['UpdateEntitlement.SourceWindowMismatch', 'Refusals.sourceWindowMismatch'],
    ['UpdateEntitlement.CombinedWindowMismatch', 'Refusals.sourceWindowMismatch'],
    ['UpdateEntitlement.SourceIsCombined', 'Refusals.sourceIsCombined'],
    ['UpdateEntitlement.SourceIsPerResource', 'Refusals.sourceIsPerResource'],
    [
      'UpdateEntitlement.SourceUnsupportedAggregation',
      'Refusals.sourceUnsupportedAggregation',
    ],
    ['UpdateEntitlement.SourceUnsupportedType', 'Refusals.sourceUnsupportedType'],
    ['UpdateEntitlement.SourceNotFound', 'Refusals.sourceNotFound'],
    ['UpdateEntitlement.CombinedSourceDuplicate', 'Errors.sourceDuplicate'],
  ] as const)('shows the refusal %s on the sources', async (code, sentence) => {
    renderHook(() => useEntitlementSourcesForm(credits, onSaved), { wrapper });
    // The API answers a source that does not exist with a 404, the other
    // refusals about the sources with a 422.
    const status = code === 'UpdateEntitlement.SourceNotFound' ? 404 : 422;
    server.use(
      handleUpdateEntitlement(() =>
        HttpResponse.json(
          { code, detail: 'The API says it in English', status },
          { status },
        ),
      ),
    );
    const setFieldMeta = vi.fn();

    await submit({
      getFieldMeta: () => ({}),
      getFieldValue: () => sources,
      setFieldMeta,
      store: { subscribe: () => ({ unsubscribe: vi.fn() }) },
    });

    expect(setFieldMeta).toHaveBeenCalledWith('sources', expect.any(Function));
    const [, update] = setFieldMeta.mock.calls[0];
    expect(update({}).errorMap.onServer.message).toBe(
      `Pages.Entitlements.Mutation.Form.${sentence}`,
    );
    expect(toast.error).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });
});
