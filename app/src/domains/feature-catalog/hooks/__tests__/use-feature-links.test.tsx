import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { FeatureFlagLinkChange } from '@/api-client';
import {
  getFeatureQueryKey,
  listFeatureHistoryInfiniteQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import {
  handleLinkFeatureToEntitlement,
  handleLinkFeatureToFlag,
  handleLinkFeatureToRelease,
  handleListReleases,
  handleUnlinkFeatureFromEntitlement,
  handleUnlinkFeatureFromFlag,
  handleUnlinkFeatureFromRelease,
} from '@/api-client/msw.gen';
import {
  allFeaturesLinkedToOptions,
  allFeaturesOptions,
  allReleasesOptions,
} from '@/lib/api/all-pages-query-options';
import { createTestClient, refusal } from '@/test-fixtures/billing-test-support';
import {
  buildFeatureEntitlementLink,
  buildFeatureFlagLink,
  buildFeatureReleaseLink,
} from '../../../../../e2e/app/_support/fixtures';
import {
  featureLinkedEntitlementsQueryOptions,
  featureLinkedFlagsQueryOptions,
  featureLinkedReleasesQueryOptions,
} from '../../queries/feature-link-query-options';
import {
  useLinkFeatureEntitlement,
  useLinkFeatureFlag,
  useLinkFeatureRelease,
  useUnlinkFeatureEntitlement,
  useUnlinkFeatureFlag,
  useUnlinkFeatureRelease,
} from '../use-feature-links';

// The writes to the links of a Feature, as the console makes them: what each sends, what it refreshes
// before it is done and what it leaves alone, and what a refusal that says the screen is out of date
// refreshes.

const FLAG = buildFeatureFlagLink({ flag: { slug: 'new-dashboard' }, role: 'GATING' });
const SEATS = buildFeatureEntitlementLink({ entitlement: { slug: 'seats' } });
const V140 = buildFeatureReleaseLink({
  release: { slug: 'release-1-4-0', version: 'v1.4.0' },
});

// What the screens hold: the links of the Feature, its history, its page, the lists of Features, the
// Features narrowed by the flag, by the entitlement and by the Release, and the same links of another
// Feature.
function filledClient() {
  const client = createTestClient();
  const keys = {
    allFeatures: allFeaturesOptions().queryKey,
    byEntitlement: allFeaturesLinkedToOptions({ entitlement: 'seats' }).queryKey,
    byFlag: allFeaturesLinkedToOptions({ flag: 'new-dashboard' }).queryKey,
    byRelease: allFeaturesLinkedToOptions({ release: 'release-1-4-0' }).queryKey,
    entitlements: featureLinkedEntitlementsQueryOptions('csv-export').queryKey,
    entitlementsEnded: featureLinkedEntitlementsQueryOptions('csv-export', true).queryKey,
    feature: getFeatureQueryKey({ path: { featureSlug: 'csv-export' } }),
    flags: featureLinkedFlagsQueryOptions('csv-export').queryKey,
    flagsEnded: featureLinkedFlagsQueryOptions('csv-export', true).queryKey,
    history: listFeatureHistoryInfiniteQueryKey({
      path: { featureSlug: 'csv-export' },
      query: { limit: 50 },
    }),
    otherFlags: featureLinkedFlagsQueryOptions('pdf-export').queryKey,
    otherHistory: listFeatureHistoryInfiniteQueryKey({
      path: { featureSlug: 'pdf-export' },
      query: { limit: 50 },
    }),
    otherReleases: featureLinkedReleasesQueryOptions('pdf-export').queryKey,
    releaseChoices: allReleasesOptions().queryKey,
    releases: featureLinkedReleasesQueryOptions('csv-export').queryKey,
    releasesEnded: featureLinkedReleasesQueryOptions('csv-export', true).queryKey,
  };
  for (const key of Object.values(keys)) {
    client.setQueryData(key, { hasMore: false, items: [] });
  }

  return { client, keys };
}

const staleKeys = (client: QueryClient, keys: Record<string, readonly unknown[]>) =>
  Object.entries(keys)
    .filter(([, key]) => client.getQueryState(key)?.isInvalidated === true)
    .map(([name]) => name)
    .sort();

const wrapperOf =
  (client: QueryClient) =>
  ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

const FLAG_PATH = { featureFlagSlug: 'new-dashboard', featureSlug: 'csv-export' };
const ENTITLEMENT_PATH = { entitlementSlug: 'seats', featureSlug: 'csv-export' };
const RELEASE_PATH = { featureSlug: 'csv-export', releaseSlug: 'release-1-4-0' };

describe('the mutation that links a Feature to a flag', () => {
  it('sends the role, or none, and refreshes the links, the history and the Features of the flag, not the Feature itself', async () => {
    const bodies: Array<FeatureFlagLinkChange | undefined> = [];
    server.use(
      handleLinkFeatureToFlag(async ({ request }) => {
        const text = await request.text();
        bodies.push(text ? (JSON.parse(text) as FeatureFlagLinkChange) : undefined);

        return HttpResponse.json(FLAG);
      }),
    );
    const { client, keys } = filledClient();
    const { result } = renderHook(() => useLinkFeatureFlag(), {
      wrapper: wrapperOf(client),
    });

    await act(() =>
      result.current.mutateAsync({ body: { role: 'GATING' }, path: FLAG_PATH }),
    );
    expect(staleKeys(client, keys)).toEqual(['byFlag', 'flags', 'flagsEnded', 'history']);
    await act(() => result.current.mutateAsync({ path: FLAG_PATH }));

    expect(bodies).toEqual([{ role: 'GATING' }, undefined]);
  });

  it('answers with the link', async () => {
    server.use(handleLinkFeatureToFlag(() => HttpResponse.json(FLAG)));
    const { client } = filledClient();
    const { result } = renderHook(() => useLinkFeatureFlag(), {
      wrapper: wrapperOf(client),
    });

    await expect(
      act(() => result.current.mutateAsync({ path: FLAG_PATH })),
    ).resolves.toEqual(FLAG);
  });

  it('refreshes the links and the Features of the flag when the flag is another Feature’s, and the refusal is thrown for the dialog', async () => {
    server.use(
      handleLinkFeatureToFlag(() =>
        refusal(409, {
          code: 'LinkFeatureToFlag.FlagLinkedElsewhere',
          detail: 'Feature flag "new-dashboard" is already linked to Feature "pdf-export"',
        }),
      ),
    );
    const { client, keys } = filledClient();
    const { result } = renderHook(() => useLinkFeatureFlag(), {
      wrapper: wrapperOf(client),
    });

    await expect(
      act(() => result.current.mutateAsync({ path: FLAG_PATH })),
    ).rejects.toMatchObject({
      data: { code: 'LinkFeatureToFlag.FlagLinkedElsewhere' },
    });

    expect(staleKeys(client, keys)).toEqual(['byFlag', 'flags', 'flagsEnded', 'history']);
  });

  it('reads the Feature again too when it is the Feature that is gone', async () => {
    server.use(
      handleLinkFeatureToFlag(() =>
        refusal(404, { code: 'LinkFeatureToFlag.NotFound', detail: 'Feature "csv-export" not found' }),
      ),
    );
    const { client, keys } = filledClient();
    const { result } = renderHook(() => useLinkFeatureFlag(), {
      wrapper: wrapperOf(client),
    });

    await expect(
      act(() => result.current.mutateAsync({ path: FLAG_PATH })),
    ).rejects.toBeDefined();

    // The lists of Features are all read again with the Feature's own queries, which are gone.
    expect(staleKeys(client, keys)).toEqual([
      'allFeatures',
      'byEntitlement',
      'byFlag',
      'byRelease',
      'feature',
      'flags',
      'flagsEnded',
      'history',
    ]);
  });

  it('refreshes nothing for a refusal that says nothing is out of date', async () => {
    server.use(
      handleLinkFeatureToFlag(() =>
        refusal(422, { code: 'LinkFeatureToFlag.InvalidRole', detail: 'the role is one of GATING' }),
      ),
    );
    const { client, keys } = filledClient();
    const { result } = renderHook(() => useLinkFeatureFlag(), {
      wrapper: wrapperOf(client),
    });

    await expect(
      act(() => result.current.mutateAsync({ path: FLAG_PATH })),
    ).rejects.toBeDefined();

    expect(staleKeys(client, keys)).toEqual([]);
  });
});

describe('the mutation that unlinks a Feature from a flag', () => {
  it('sends the request and refreshes the same as a link does', async () => {
    const requests: string[] = [];
    server.use(
      handleUnlinkFeatureFromFlag(({ params }) => {
        requests.push(`${String(params.featureSlug)}/${String(params.featureFlagSlug)}`);

        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { client, keys } = filledClient();
    const { result } = renderHook(() => useUnlinkFeatureFlag(), {
      wrapper: wrapperOf(client),
    });

    await act(() => result.current.mutateAsync({ path: FLAG_PATH }));

    expect(requests).toEqual(['csv-export/new-dashboard']);
    expect(staleKeys(client, keys)).toEqual(['byFlag', 'flags', 'flagsEnded', 'history']);
  });

  it('refreshes the links when the pair was unlinked meanwhile', async () => {
    server.use(
      handleUnlinkFeatureFromFlag(() =>
        refusal(404, {
          code: 'UnlinkFeatureFromFlag.NotLinked',
          detail: 'Feature "csv-export" is not linked to feature flag "new-dashboard"',
        }),
      ),
    );
    const { client, keys } = filledClient();
    const { result } = renderHook(() => useUnlinkFeatureFlag(), {
      wrapper: wrapperOf(client),
    });

    await expect(
      act(() => result.current.mutateAsync({ path: FLAG_PATH })),
    ).rejects.toMatchObject({
      data: { code: 'UnlinkFeatureFromFlag.NotLinked' },
    });

    expect(staleKeys(client, keys)).toEqual(['byFlag', 'flags', 'flagsEnded', 'history']);
  });
});

describe('the mutations that link and unlink a Feature and an entitlement', () => {
  it('link, and refresh the links to entitlements, the history and the Features of the entitlement', async () => {
    server.use(handleLinkFeatureToEntitlement(() => HttpResponse.json(SEATS)));
    const { client, keys } = filledClient();
    const { result } = renderHook(() => useLinkFeatureEntitlement(), {
      wrapper: wrapperOf(client),
    });

    await act(() => result.current.mutateAsync({ path: ENTITLEMENT_PATH }));

    expect(staleKeys(client, keys)).toEqual([
      'byEntitlement',
      'entitlements',
      'entitlementsEnded',
      'history',
    ]);
  });

  it('unlink, and refresh the same', async () => {
    server.use(
      handleUnlinkFeatureFromEntitlement(() => new HttpResponse(null, { status: 204 })),
    );
    const { client, keys } = filledClient();
    const { result } = renderHook(() => useUnlinkFeatureEntitlement(), {
      wrapper: wrapperOf(client),
    });

    await act(() => result.current.mutateAsync({ path: ENTITLEMENT_PATH }));

    expect(staleKeys(client, keys)).toEqual([
      'byEntitlement',
      'entitlements',
      'entitlementsEnded',
      'history',
    ]);
  });

  it('refresh the links when the entitlement is gone, and refresh nothing for a combined one, which is refused for what it is', async () => {
    server.use(
      handleLinkFeatureToEntitlement(({ params }) =>
        params.entitlementSlug === 'total-usage'
          ? refusal(422, {
              code: 'LinkFeatureToEntitlement.EntitlementIsCombined',
              detail: 'a combined entitlement is not granted',
            })
          : refusal(404, {
              code: 'LinkFeatureToEntitlement.EntitlementNotFound',
              detail: 'Entitlement "seats" not found',
            }),
      ),
    );
    const { client, keys } = filledClient();
    const { result } = renderHook(() => useLinkFeatureEntitlement(), {
      wrapper: wrapperOf(client),
    });

    await expect(
      act(() =>
        result.current.mutateAsync({
          path: { entitlementSlug: 'total-usage', featureSlug: 'csv-export' },
        }),
      ),
    ).rejects.toBeDefined();
    expect(staleKeys(client, keys)).toEqual([]);

    await expect(
      act(() => result.current.mutateAsync({ path: ENTITLEMENT_PATH })),
    ).rejects.toBeDefined();
    expect(staleKeys(client, keys)).toEqual([
      'byEntitlement',
      'entitlements',
      'entitlementsEnded',
      'history',
    ]);
  });
});

describe('the mutations that name a Release for a Feature and withdraw it', () => {
  it('name it, and refresh the Releases of the Feature, its history and the Features of the Release', async () => {
    server.use(handleLinkFeatureToRelease(() => HttpResponse.json(V140)));
    const { client, keys } = filledClient();
    const { result } = renderHook(() => useLinkFeatureRelease(), {
      wrapper: wrapperOf(client),
    });

    await expect(
      act(() => result.current.mutateAsync({ path: RELEASE_PATH })),
    ).resolves.toEqual(V140);

    expect(staleKeys(client, keys)).toEqual(['byRelease', 'history', 'releases', 'releasesEnded']);
  });

  it('withdraw it, and refresh the same', async () => {
    const requests: string[] = [];
    server.use(
      handleUnlinkFeatureFromRelease(({ params }) => {
        requests.push(`${String(params.featureSlug)}/${String(params.releaseSlug)}`);

        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { client, keys } = filledClient();
    const { result } = renderHook(() => useUnlinkFeatureRelease(), {
      wrapper: wrapperOf(client),
    });

    await act(() => result.current.mutateAsync({ path: RELEASE_PATH }));

    expect(requests).toEqual(['csv-export/release-1-4-0']);
    expect(staleKeys(client, keys)).toEqual(['byRelease', 'history', 'releases', 'releasesEnded']);
  });

  it.each([
    [
      'UnlinkFeatureFromRelease.NotLinked',
      'Release "release-1-4-0" is not named for Feature "csv-export"',
      ['byRelease', 'history', 'releases', 'releasesEnded'],
    ],
    // The Release is gone: the list it is chosen from still holds it, so it is read again too.
    [
      'UnlinkFeatureFromRelease.ReleaseNotFound',
      'Release "release-1-4-0" not found',
      ['byRelease', 'history', 'releaseChoices', 'releases', 'releasesEnded'],
    ],
  ] as const)('refresh what is out of date after %s, and throw the refusal', async (code, detail, stale) => {
    server.use(
      handleUnlinkFeatureFromRelease(() => refusal(404, { code, detail })),
    );
    const { client, keys } = filledClient();
    const { result } = renderHook(() => useUnlinkFeatureRelease(), {
      wrapper: wrapperOf(client),
    });

    await expect(
      act(() => result.current.mutateAsync({ path: RELEASE_PATH })),
    ).rejects.toMatchObject({ data: { code } });

    expect(staleKeys(client, keys)).toEqual(stale);
  });

  it('read the Releases to choose from again when the Release to name is gone', async () => {
    server.use(
      handleLinkFeatureToRelease(() =>
        refusal(404, {
          code: 'LinkFeatureToRelease.ReleaseNotFound',
          detail: 'Release "release-1-4-0" not found',
        }),
      ),
    );
    const { client, keys } = filledClient();
    const { result } = renderHook(() => useLinkFeatureRelease(), {
      wrapper: wrapperOf(client),
    });

    await expect(
      act(() => result.current.mutateAsync({ path: RELEASE_PATH })),
    ).rejects.toMatchObject({
      data: { code: 'LinkFeatureToRelease.ReleaseNotFound' },
    });

    expect(staleKeys(client, keys)).toEqual([
      'byRelease',
      'history',
      'releaseChoices',
      'releases',
      'releasesEnded',
    ]);
  });

  it.each([
    [
      'the link',
      useLinkFeatureRelease,
      handleLinkFeatureToRelease,
      'LinkFeatureToRelease.ReleaseNotFound',
    ],
    [
      'the withdrawal',
      useUnlinkFeatureRelease,
      handleUnlinkFeatureFromRelease,
      'UnlinkFeatureFromRelease.ReleaseNotFound',
    ],
  ] as const)(
    'say the refusal of %s without waiting for the Releases to be read again',
    async (_write, useWrite, handleWrite, code) => {
      let reads = 0;
      let answerReleases!: () => void;
      const held = new Promise<void>((resolve) => {
        answerReleases = resolve;
      });
      server.use(
        handleListReleases(async () => {
          reads += 1;
          if (reads > 1) {
            await held;
          }

          return HttpResponse.json({ hasMore: false, items: [] });
        }),
        handleWrite(() =>
          refusal(404, { code, detail: 'Release "release-1-4-0" not found' }),
        ),
      );
      // The list the dialog offers is on screen, so the refusal has it read again.
      const { result } = renderHook(
        () => ({ choices: useQuery(allReleasesOptions()), write: useWrite() }),
        { wrapper: wrapperOf(createTestClient()) },
      );
      await waitFor(() => expect(result.current.choices.isSuccess).toBe(true));

      act(() => result.current.write.mutate({ path: RELEASE_PATH }));

      await waitFor(() => expect(result.current.write.isError).toBe(true));
      expect(reads).toBe(2);
      expect(result.current.choices.isFetching).toBe(true);
      answerReleases();
      await waitFor(() => expect(result.current.choices.isFetching).toBe(false));
    },
  );

  it('read the Feature again too when it is the Feature that is gone', async () => {
    server.use(
      handleLinkFeatureToRelease(() =>
        refusal(404, {
          code: 'LinkFeatureToRelease.NotFound',
          detail: 'Feature "csv-export" not found',
        }),
      ),
    );
    const { client, keys } = filledClient();
    const { result } = renderHook(() => useLinkFeatureRelease(), {
      wrapper: wrapperOf(client),
    });

    await expect(
      act(() => result.current.mutateAsync({ path: RELEASE_PATH })),
    ).rejects.toBeDefined();

    expect(staleKeys(client, keys)).toEqual([
      'allFeatures',
      'byEntitlement',
      'byFlag',
      'byRelease',
      'feature',
      'history',
      'releases',
      'releasesEnded',
    ]);
  });
});
