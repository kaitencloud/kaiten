import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Release } from '@/api-client';
import { getReleaseBySlugQueryKey } from '@/api-client/@tanstack/react-query.gen';
import { handleDeleteRelease } from '@/api-client/msw.gen';
import { featuresLinkedToReleaseQueryOptions } from '@/domains/feature-catalog';
import {
  createLoadedPageClient,
  refusal,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { useDeleteReleaseMutation } from '../use-delete-release-mutation';

// The mutation that deletes a release is about the release its request was sent for, whatever its
// caller shows by the time the answer comes: a row of a list can show another one by then.

const { router, toast } = vi.hoisted(() => ({
  router: { queryClient: undefined as unknown },
  toast: { error: vi.fn(), success: vi.fn() },
}));

vi.mock('sonner', () => ({ toast }));
vi.mock('@tanstack/react-router', () => ({
  useRouteContext: () => router,
}));

useBillingTexts();

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
});

type Deleted = Pick<Release, 'slug' | 'version'>;

const SENT: Deleted = { slug: 'release-1-6-0', version: 'v1.6.0' };
const SHOWN_SINCE: Deleted = { slug: 'release-1-4-0', version: 'v1.4.0' };

const readOf = (releaseSlug: string) =>
  getReleaseBySlugQueryKey({ path: { releaseSlug } });
const featuresOf = (releaseSlug: string) =>
  featuresLinkedToReleaseQueryOptions(releaseSlug).queryKey;

/** Sends the deletion, shows the other release, then lets the API answer. */
async function answerOnceAnotherReleaseIsShown(answer: () => Response) {
  const client = createLoadedPageClient();
  router.queryClient = client;
  for (const slug of ['release-1-6-0', 'release-1-4-0']) {
    client.setQueryData(readOf(slug), { id: slug, slug } as Release);
    client.setQueryData(featuresOf(slug), { hasMore: false, items: [] });
  }
  let reached = false;
  let release = () => {};
  const answered = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    handleDeleteRelease(async () => {
      reached = true;
      await answered;

      return answer();
    }),
  );
  const hook = renderHook((shown: Deleted) => useDeleteReleaseMutation(shown), {
    initialProps: SENT,
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });

  act(() => hook.result.current.mutate({ path: { releaseSlug: SENT.slug! } }));
  await waitFor(() => expect(reached).toBe(true));
  hook.rerender(SHOWN_SINCE);
  release();
  await waitFor(() => expect(client.isMutating()).toBe(0));

  return client;
}

describe('a deletion answered once its caller shows another release', () => {
  it('forgets the release it was sent for, and reads again the Features that named it', async () => {
    const client = await answerOnceAnotherReleaseIsShown(
      () => new HttpResponse(null, { status: 204 }),
    );

    expect(client.getQueryState(readOf('release-1-6-0'))).toBeUndefined();
    expect(client.getQueryState(readOf('release-1-4-0'))).toBeDefined();
    expect(
      client.getQueryState(featuresOf('release-1-6-0'))?.isInvalidated,
    ).toBe(true);
    expect(
      client.getQueryState(featuresOf('release-1-4-0'))?.isInvalidated,
    ).toBe(false);
  });

  it('names in a refusal the release it was sent for, and reads that one again', async () => {
    const client = await answerOnceAnotherReleaseIsShown(() =>
      refusal(409, {
        code: 'DeleteRelease.InUseConflict',
        detail: 'Release with slug "release-1-6-0" is still deployed',
      }),
    );

    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      'Release v1.6.0 has been deployed to a zone, so it cannot be deleted.',
    );
    expect(client.getQueryState(readOf('release-1-6-0'))?.isInvalidated).toBe(
      true,
    );
    expect(client.getQueryState(readOf('release-1-4-0'))?.isInvalidated).toBe(
      false,
    );
  });

  it('does the same of a release somebody else deleted first', async () => {
    const client = await answerOnceAnotherReleaseIsShown(() =>
      refusal(404, {
        code: 'DeleteRelease.NotFound',
        detail: 'Release with slug "release-1-6-0" was not found',
      }),
    );

    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      'Release v1.6.0 was already deleted.',
    );
    expect(client.getQueryState(readOf('release-1-6-0'))).toBeUndefined();
    expect(client.getQueryState(readOf('release-1-4-0'))).toBeDefined();
    expect(
      client.getQueryState(featuresOf('release-1-6-0'))?.isInvalidated,
    ).toBe(true);
  });
});
