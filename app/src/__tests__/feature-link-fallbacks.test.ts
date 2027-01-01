import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vite-plus/test';
import {
  getFeatureFlags,
  listEntitlements,
  listFeatureLinkedEntitlements,
  listFeatureLinkedFlags,
  listFeatureLinkedReleases,
  listFeatures,
  listReleases,
} from '@/api-client';
import { handleListFeatureLinkedFlags } from '@/api-client/msw.gen';
import { server } from './msw-server';

// A page of a Feature, of a flag, of an entitlement or of a Release that a test or a story mounts without a world
// of Features gets an empty answer from the reads of the links, not a failed request: the network of
// the unit tests answers them (`msw-server.ts`), and so does the one of the stories.

describe('the reads of the links of a Feature, when the test declares none', () => {
  it('answer an empty list of the flags and of the entitlements a Feature is linked to', async () => {
    const flags = await listFeatureLinkedFlags({
      path: { featureSlug: 'csv-export' },
      query: { includeEnded: true },
      throwOnError: true,
    });
    const entitlements = await listFeatureLinkedEntitlements({
      path: { featureSlug: 'csv-export' },
      throwOnError: true,
    });

    expect(flags.data).toEqual([]);
    expect(entitlements.data).toEqual([]);
  });

  it('answer an empty list of the Releases named for a Feature', async () => {
    const releases = await listFeatureLinkedReleases({
      path: { featureSlug: 'csv-export' },
      query: { includeEnded: true },
      throwOnError: true,
    });

    expect(releases.data).toEqual([]);
  });

  it('answer an empty page of the Features narrowed by a flag, an entitlement or a Release', async () => {
    for (const query of [
      { flag: 'new-dashboard' },
      { entitlement: 'seats' },
      { release: 'release-1-4-0' },
    ]) {
      const page = await listFeatures({ query, throwOnError: true });

      expect(page.data).toEqual({ hasMore: false, items: [] });
    }
  });

  it('answer an empty page of the flags of the organization, which the card of a Feature reads', async () => {
    const page = await getFeatureFlags({ throwOnError: true });

    expect(page.data).toEqual({ hasMore: false, items: [] });
  });

  it('answer an empty page of the entitlements of the organization, which the card of a Feature reads', async () => {
    const page = await listEntitlements({ throwOnError: true });

    expect(page.data).toEqual({ hasMore: false, items: [] });
  });

  it('answer an empty page of the Releases of the organization, which the card of a Feature reads', async () => {
    const page = await listReleases({ throwOnError: true });

    expect(page.data).toEqual({ hasMore: false, items: [] });
  });

  it('give way to the answer a test declares', async () => {
    server.use(
      handleListFeatureLinkedFlags(() =>
        HttpResponse.json([], { headers: { 'X-Declared': 'yes' } }),
      ),
    );

    const flags = await listFeatureLinkedFlags({
      path: { featureSlug: 'csv-export' },
      throwOnError: true,
    });

    expect(flags.response.headers.get('X-Declared')).toBe('yes');
  });
});
