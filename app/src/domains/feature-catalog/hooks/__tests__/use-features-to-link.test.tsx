import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { handleListFeatures } from '@/api-client/msw.gen';
import { createTestClient, refusal } from '@/test-fixtures/billing-test-support';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import { useFeaturesToLink } from '../use-features-to-link';

function featuresHook() {
  const client = createTestClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  return renderHook(() => useFeaturesToLink(), { wrapper }).result;
}

describe('the Features a flag, an entitlement or a Release can be linked to', () => {
  it('reads every page of the list and leaves the archived ones out', async () => {
    const pages = [
      {
        hasMore: true,
        items: [
          buildFeature({ name: 'Planned one', slug: 'a', stage: 'PLANNED' }),
          buildFeature({ name: 'Archived one', slug: 'b', stage: 'ARCHIVED' }),
        ],
        nextCursor: 'next',
      },
      {
        hasMore: false,
        items: [
          buildFeature({ name: 'Old one', slug: 'c', stage: 'DEPRECATED' }),
        ],
      },
    ];
    server.use(
      handleListFeatures(({ request }) =>
        HttpResponse.json(
          pages[new URL(request.url).searchParams.has('cursor') ? 1 : 0],
        ),
      ),
    );
    const result = featuresHook();

    await waitFor(() =>
      expect(result.current.features?.map((feature) => feature.slug)).toEqual([
        'a',
        'c',
      ]),
    );
    expect(result.current.isError).toBe(false);
  });

  it('says the read failed, and reads again when asked', async () => {
    server.use(handleListFeatures(() => refusal(503, { detail: 'Down.' })));
    const result = featuresHook();
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.features).toBeUndefined();

    server.use(
      handleListFeatures(() =>
        HttpResponse.json({ hasMore: false, items: [] }),
      ),
    );
    result.current.retry();

    await waitFor(() => expect(result.current.features).toEqual([]));
  });
});
