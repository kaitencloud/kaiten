import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { handleListReleases } from '@/api-client/msw.gen';
import {
  createTestClient,
  refusal,
  sessionToken,
} from '@/test-fixtures/billing-test-support';
import { useFeatureReleases } from '../use-feature-releases';

const getAuthToken = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));

beforeEach(() => {
  getAuthToken.mockReset();
});

const release = (version: string, slug?: string) => ({
  createdAt: '2026-03-12T09:00:00.000Z',
  createdBy: { id: 'user-ada', name: 'Ada Lovelace' },
  id: `release-${version}`,
  ...(slug === undefined ? {} : { slug }),
  version,
});

/** Serves the Releases, and counts how many times they were asked for. */
function serveReleases(items: ReturnType<typeof release>[]) {
  const reads = { count: 0 };
  server.use(
    handleListReleases(() => {
      reads.count += 1;

      return HttpResponse.json({ hasMore: false, items });
    }),
  );

  return reads;
}

function renderReleases() {
  const client = createTestClient();

  return renderHook(() => useFeatureReleases(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

describe('the Releases a change of stage can name', () => {
  it('say they are loading, and ask for nothing, while the scopes of the session are being read', async () => {
    getAuthToken.mockReturnValue(new Promise(() => undefined));
    const reads = serveReleases([release('v1.4.0', 'release-1-4-0')]);

    const { result } = renderReleases();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(result.current.state).toBe('loading');
    expect(result.current.releases).toEqual([]);
    expect(reads.count).toBe(0);
  });

  it('say the session needs a scope, and ask for nothing, once the token says it holds none to list them', async () => {
    getAuthToken.mockResolvedValue(sessionToken(['write:features']));
    const reads = serveReleases([release('v1.4.0', 'release-1-4-0')]);

    const { result } = renderReleases();

    await waitFor(() => expect(result.current.state).toBe('needsScope'));
    expect(result.current.releases).toEqual([]);
    expect(reads.count).toBe(0);
  });

  it.each([
    ['read:releases', ['read:releases']],
    ['read:*', ['read:*']],
    ['write:releases, which covers reading them', ['write:releases']],
    ['a token that says nothing of its scopes', []],
  ])(
    'are read once, with %s, and ready as slug and version',
    async (_name, scopes) => {
      getAuthToken.mockResolvedValue(sessionToken(scopes));
      const reads = serveReleases([
        release('v1.4.0', 'release-1-4-0'),
        release('v1.3.0', 'release-1-3-0'),
      ]);

      const { result } = renderReleases();

      await waitFor(() => expect(result.current.state).toBe('ready'));
      expect(result.current.releases).toEqual([
        { slug: 'release-1-4-0', version: 'v1.4.0' },
        { slug: 'release-1-3-0', version: 'v1.3.0' },
      ]);
      expect(reads.count).toBe(1);
    },
  );

  it('leave out a Release that has no slug, which the API cannot be told to name', async () => {
    getAuthToken.mockResolvedValue(undefined);
    serveReleases([
      release('v2.0.0-draft'),
      release('v1.4.0', 'release-1-4-0'),
    ]);

    const { result } = renderReleases();

    await waitFor(() => expect(result.current.state).toBe('ready'));
    expect(result.current.releases).toEqual([
      { slug: 'release-1-4-0', version: 'v1.4.0' },
    ]);
  });

  it('say there is none to name when the organization has none, or none has a slug', async () => {
    getAuthToken.mockResolvedValue(undefined);
    serveReleases([release('v2.0.0-draft')]);

    const { result } = renderReleases();

    await waitFor(() => expect(result.current.state).toBe('empty'));
    expect(result.current.releases).toEqual([]);
  });

  it('say the read failed, with no retry behind the dialog, and read again on request', async () => {
    getAuthToken.mockResolvedValue(undefined);
    let reads = 0;
    server.use(
      handleListReleases(() => {
        reads += 1;

        return reads === 1
          ? refusal(503, { detail: 'down' })
          : HttpResponse.json({
              hasMore: false,
              items: [release('v1.4.0', 'release-1-4-0')],
            });
      }),
    );

    const { result } = renderReleases();

    await waitFor(() => expect(result.current.state).toBe('failed'));
    expect(reads).toBe(1);
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.state).toBe('ready'));
    expect(reads).toBe(2);
  });
});
