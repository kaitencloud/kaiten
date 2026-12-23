import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
  getFeatureQueryKey,
  listFeatureHistoryInfiniteQueryKey,
  listFeaturesQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import { releaseManagementOverviewQueryOptions } from '@/domains/release-management';
import {
  allFeaturesLinkedToOptions,
  allFeaturesOptions,
  allReleasesOptions,
} from '@/lib/api/all-pages-query-options';
import {
  invalidateEntitlementLink,
  invalidateFeatureLinkedEntitlements,
  invalidateFeatureLinkedFlags,
  invalidateFeatureLinkedReleases,
  invalidateFeaturesLinkedTo,
  invalidateFlagLink,
  invalidateReleaseChoices,
  invalidateReleaseLink,
} from '../feature-link-invalidation';
import {
  featureLinkedEntitlementsQueryOptions,
  featureLinkedFlagsQueryOptions,
  featureLinkedReleasesQueryOptions,
} from '../feature-link-query-options';

// What a screen of the links holds in the cache: the links of two Features, with and without the
// ended ones, their history, the Features themselves, every list of Features and the lists narrowed
// by a flag, an entitlement or a Release.
function filledClient() {
  // What is refetched has no read behind it here, which fails at once and is not tried again.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const keys = {
    allFeatures: allFeaturesOptions().queryKey,
    byEntitlement: allFeaturesLinkedToOptions({ entitlement: 'seats' }).queryKey,
    byFlag: allFeaturesLinkedToOptions({ flag: 'new-dashboard' }).queryKey,
    byOtherEntitlement: allFeaturesLinkedToOptions({ entitlement: 'storage' }).queryKey,
    byOtherFlag: allFeaturesLinkedToOptions({ flag: 'export-formats' }).queryKey,
    byOtherRelease: allFeaturesLinkedToOptions({ release: 'release-1-6-0' }).queryKey,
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
    releaseOverview: releaseManagementOverviewQueryOptions.queryKey,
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

describe('after a write to a link of a Feature to a flag', () => {
  it('marks stale the links of the Feature to flags with the ended ones and without, its history and the Features of that flag, and nothing else', async () => {
    const { client, keys } = filledClient();

    await invalidateFlagLink(client, 'csv-export', 'new-dashboard');

    // The Feature itself shows nothing a link changes; the whole list of Features neither.
    expect(staleKeys(client, keys)).toEqual(['byFlag', 'flags', 'flagsEnded', 'history']);
  });

  it('leaves the lists of the entitlements of the Feature alone', async () => {
    const { client, keys } = filledClient();

    await invalidateFlagLink(client, 'csv-export', 'new-dashboard');

    expect(staleKeys(client, keys)).not.toContain('entitlements');
  });
});

describe('after a write to a link of a Feature to an entitlement', () => {
  it('marks stale the links of the Feature to entitlements, its history and the Features of that entitlement, and nothing else', async () => {
    const { client, keys } = filledClient();

    await invalidateEntitlementLink(client, 'csv-export', 'seats');

    expect(staleKeys(client, keys)).toEqual([
      'byEntitlement',
      'entitlements',
      'entitlementsEnded',
      'history',
    ]);
  });
});

describe('after a Release is named for a Feature, or withdrawn', () => {
  it('marks stale the Releases of the Feature with the ended entries and without, its history and the Features of that Release, and nothing else', async () => {
    const { client, keys } = filledClient();

    await invalidateReleaseLink(client, 'csv-export', 'release-1-4-0');

    // The Feature itself shows nothing of them; the whole list of Features neither.
    expect(staleKeys(client, keys)).toEqual([
      'byRelease',
      'history',
      'releases',
      'releasesEnded',
    ]);
  });
});

describe('after a refusal that says a Release is gone', () => {
  it('marks stale the Releases a link is chosen from and those the list of releases draws, and nothing else', async () => {
    const { client, keys } = filledClient();

    await invalidateReleaseChoices(client);

    expect(staleKeys(client, keys)).toEqual([
      'releaseChoices',
      'releaseOverview',
    ]);
  });
});

describe('the parts of it', () => {
  it('reaches the Releases of one Feature, and not those of another', async () => {
    const { client, keys } = filledClient();

    await invalidateFeatureLinkedReleases(client, 'csv-export');
    expect(staleKeys(client, keys)).toEqual(['releases', 'releasesEnded']);
  });

  it('reaches the links of one Feature to flags, and not those of another', async () => {
    const { client, keys } = filledClient();

    await invalidateFeatureLinkedFlags(client, 'csv-export');
    expect(staleKeys(client, keys)).toEqual(['flags', 'flagsEnded']);
  });

  it('reaches the links of one Feature to entitlements', async () => {
    const { client, keys } = filledClient();

    await invalidateFeatureLinkedEntitlements(client, 'csv-export');
    expect(staleKeys(client, keys)).toEqual(['entitlements', 'entitlementsEnded']);
  });

  it('reaches the Features narrowed by a flag, by an entitlement or by a Release, and only that one', async () => {
    const { client, keys } = filledClient();

    await invalidateFeaturesLinkedTo(client, { flag: 'new-dashboard' });
    expect(staleKeys(client, keys)).toEqual(['byFlag']);
    await invalidateFeaturesLinkedTo(client, { entitlement: 'seats' });
    expect(staleKeys(client, keys)).toEqual(['byEntitlement', 'byFlag']);
    await invalidateFeaturesLinkedTo(client, { release: 'release-1-4-0' });
    expect(staleKeys(client, keys)).toEqual(['byEntitlement', 'byFlag', 'byRelease']);
  });

  it('reads the Features of a flag again though none is on screen, so that its page does not draw them from the cache', async () => {
    const client = new QueryClient();
    const queryKey = allFeaturesLinkedToOptions({ flag: 'new-dashboard' }).queryKey;
    const queryFn = vi.fn().mockResolvedValue({ hasMore: false, items: [] });
    await client.fetchQuery({ queryFn, queryKey });
    expect(client.getQueryCache().find({ queryKey })?.getObserversCount()).toBe(0);

    await invalidateFeaturesLinkedTo(client, { flag: 'new-dashboard' });

    expect(queryFn).toHaveBeenCalledTimes(2);
  });

  it('asks for every stale list of them to be read again, not the ones on screen alone', async () => {
    const { client } = filledClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    await invalidateFeaturesLinkedTo(client, { flag: 'a' });

    expect(invalidate).toHaveBeenCalledWith({
      queryKey: listFeaturesQueryKey({ query: { flag: 'a' } }),
      refetchType: 'all',
    });
  });
});
