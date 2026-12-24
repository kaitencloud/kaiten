import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { FeatureFlag } from '@/api-client';
import {
  handleGetFeatureFlag,
  handleUpdateFeatureFlag,
} from '@/api-client/msw.gen';
// For its side effect: the REST client then throws an `ApiError`, which carries the
// words of the API's refusal.
import '@/lib/api/bootstrap';
import { withBetaStage } from '@/domains/flag-signals';
import { useSaveFeatureFlagFields } from './use-save-feature-flag-fields';

const { cacheMock, revalidateMock } = vi.hoisted(() => ({
  cacheMock: vi.fn(),
  revalidateMock: vi.fn(),
}));

let queryClient: QueryClient;

vi.mock('@tanstack/react-router', () => ({
  useRouteContext: () => ({ queryClient }),
}));
vi.mock('../queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../queries')>()),
  mergeFeatureFlagIntoCache: cacheMock,
  revalidateFeatureFlagsListQuery: revalidateMock,
}));

const rule = {
  name: 'EU rollout',
  rule: 'instance.region == "eu"',
  type: 'basic',
  variant: 'on',
};

const opened = {
  default_variant: { type: 'basic', value: 'on' },
  description: 'Checkout',
  enabled: true,
  event_name: 'feature_flag.evaluated',
  id: 'flag-1',
  metadata: { owner: 'team-checkout' },
  name: 'New checkout',
  slug: 'new-checkout',
  targetings: [],
  type: 'boolean',
  variants: null,
} as unknown as FeatureFlag;

let stored: FeatureFlag;
let updates: Array<{ body: unknown; featureFlagSlug: string }>;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  cacheMock.mockReset();
  revalidateMock.mockReset();
  stored = opened;
  updates = [];
  server.use(
    handleGetFeatureFlag(() => HttpResponse.json(stored)),
    handleUpdateFeatureFlag(async ({ params, request }) => {
      updates.push({
        body: await request.json(),
        featureFlagSlug: params.featureFlagSlug,
      });

      return new HttpResponse(null, { status: 204 });
    }),
  );
});

const renderSave = () =>
  renderHook(() => useSaveFeatureFlagFields(opened), { wrapper });

// The name, description, status and beta stage of a flag are edited in place
// on its page, one at a time, on top of the flag as the API holds it when the
// change is sent.
describe('useSaveFeatureFlagFields', () => {
  it('sends the field that was changed on top of the flag as the API holds it now', async () => {
    const { result } = renderSave();
    // Another tab turned the flag off and saved a rule after the page read it.
    stored = {
      ...opened,
      enabled: false,
      targetings: [rule],
    } as unknown as FeatureFlag;

    await act(() => result.current({ description: 'Checkout, redesigned' }));

    expect(updates).toEqual([
      {
        body: {
          default_variant: { type: 'basic', value: 'on' },
          description: 'Checkout, redesigned',
          enabled: false,
          event_name: 'feature_flag.evaluated',
          metadata: { owner: 'team-checkout' },
          name: 'New checkout',
          slug: 'new-checkout',
          targetings: [rule],
          type: 'boolean',
          variants: null,
        },
        featureFlagSlug: 'new-checkout',
      },
    ]);
    expect(cacheMock).toHaveBeenCalledWith(
      queryClient,
      expect.objectContaining({
        description: 'Checkout, redesigned',
        enabled: false,
        slug: 'new-checkout',
        targetings: [rule],
      }),
      'new-checkout',
    );
    expect(revalidateMock).toHaveBeenCalledWith(queryClient);
  });

  it('sets the beta stage alone, keeping the metadata keys another tab changed', async () => {
    const { result } = renderSave();
    // Another tab changed the owner and set the codegen fallback meanwhile.
    stored = {
      ...opened,
      metadata: { fallback_value: true, owner: 'team-payments' },
    } as unknown as FeatureFlag;

    await act(() =>
      result.current({
        metadata: withBetaStage(opened.metadata, 'public_beta'),
      }),
    );

    expect(updates).toEqual([
      {
        body: expect.objectContaining({
          metadata: {
            fallback_value: true,
            owner: 'team-payments',
            stage: 'public_beta',
          },
        }),
        featureFlagSlug: 'new-checkout',
      },
    ]);
  });

  it('takes away a metadata key emptied in place, and only that one', async () => {
    const beta = {
      ...opened,
      metadata: { owner: 'team-checkout', stage: 'open_beta', title: 'Checkout' },
    } as unknown as FeatureFlag;
    stored = beta;
    const { result } = renderHook(() => useSaveFeatureFlagFields(beta), {
      wrapper,
    });

    await act(() =>
      result.current({ metadata: withBetaStage(beta.metadata, null) }),
    );

    expect(updates[0]?.body).toEqual(
      expect.objectContaining({
        metadata: { owner: 'team-checkout', title: 'Checkout' },
      }),
    );
  });

  it('writes nothing for a flag deleted since the page read it', async () => {
    const { result } = renderSave();
    server.use(
      handleGetFeatureFlag(() =>
        HttpResponse.json(
          {
            code: 'GetFeatureFlag.NotFound',
            detail: 'The feature flag does not exist',
            status: 404,
          },
          { status: 404 },
        ),
      ),
    );

    await expect(
      act(() => result.current({ name: 'Checkout v2' })),
    ).rejects.toBeDefined();
    expect(updates).toEqual([]);
    expect(cacheMock).not.toHaveBeenCalled();
  });
});
