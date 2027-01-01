import { QueryClient } from '@tanstack/react-query';
import { HttpResponse } from 'msw/http';
import { describe, expect, it } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { listFeaturesQueryKey } from '@/api-client/@tanstack/react-query.gen';
import { handleListFeatures } from '@/api-client/msw.gen';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import {
  featuresLinkedToEntitlementQueryOptions,
  featuresLinkedToFlagQueryOptions,
  featuresLinkedToReleaseQueryOptions,
} from '..';

// The Features a flag serves, those an entitlement is linked to and those a Release is named as
// carrying, read whole, for the pages of the flag, of the entitlement and of the Release.

const csv = buildFeature({ name: 'CSV export', slug: 'csv-export' });
const pdf = buildFeature({ name: 'PDF export', slug: 'pdf-export' });
const signal = () => ({ signal: new AbortController().signal }) as never;

describe('featuresLinkedToFlagQueryOptions', () => {
  it('asks for the Features of the flag, and walks every page', async () => {
    const asked: Array<Record<string, string>> = [];
    server.use(
      handleListFeatures(({ request }) => {
        const query = Object.fromEntries(new URL(request.url).searchParams);
        asked.push(query);

        return HttpResponse.json(
          query.cursor === 'c1'
            ? { hasMore: false, items: [pdf] }
            : { hasMore: true, items: [csv], nextCursor: 'c1' },
        );
      }),
    );
    const options = featuresLinkedToFlagQueryOptions('new-dashboard');

    await expect(options.queryFn(signal())).resolves.toEqual({
      hasMore: false,
      items: [csv, pdf],
    });
    expect(asked).toEqual([
      { flag: 'new-dashboard', limit: '200' },
      { cursor: 'c1', flag: 'new-dashboard', limit: '200' },
    ]);
  });

  it('is an empty page for a flag that serves no Feature', async () => {
    server.use(
      handleListFeatures(() => HttpResponse.json({ hasMore: false, items: [] })),
    );

    await expect(
      featuresLinkedToFlagQueryOptions('free-flag').queryFn(signal()),
    ).resolves.toEqual({ hasMore: false, items: [] });
  });

  it('has the key of the list of Features narrowed by the flag, which no other flag has', () => {
    expect(featuresLinkedToFlagQueryOptions('a').queryKey).toEqual(
      listFeaturesQueryKey({ query: { flag: 'a' } }),
    );
    expect(featuresLinkedToFlagQueryOptions('a').queryKey).not.toEqual(
      featuresLinkedToFlagQueryOptions('b').queryKey,
    );
  });
});

describe('featuresLinkedToEntitlementQueryOptions', () => {
  it('asks for the Features of the entitlement, and not for those of a flag of the same slug', async () => {
    const asked: Array<Record<string, string>> = [];
    server.use(
      handleListFeatures(({ request }) => {
        asked.push(Object.fromEntries(new URL(request.url).searchParams));

        return HttpResponse.json({ hasMore: false, items: [csv, pdf] });
      }),
    );
    const options = featuresLinkedToEntitlementQueryOptions('seats');

    await expect(options.queryFn(signal())).resolves.toMatchObject({
      items: [csv, pdf],
    });
    expect(asked).toEqual([{ entitlement: 'seats', limit: '200' }]);
    expect(options.queryKey).not.toEqual(
      featuresLinkedToFlagQueryOptions('seats').queryKey,
    );
  });

  it('is reached by the invalidation of the list of Features', () => {
    const client = new QueryClient();
    client.setQueryData(featuresLinkedToEntitlementQueryOptions('seats').queryKey, {
      hasMore: false,
      items: [],
    });

    expect(
      client.getQueryCache().findAll({ queryKey: listFeaturesQueryKey() }),
    ).toHaveLength(1);
  });
});

describe('featuresLinkedToReleaseQueryOptions', () => {
  it('asks for the Features of the Release, and walks every page', async () => {
    const asked: Array<Record<string, string>> = [];
    server.use(
      handleListFeatures(({ request }) => {
        const query = Object.fromEntries(new URL(request.url).searchParams);
        asked.push(query);

        return HttpResponse.json(
          query.cursor === 'c1'
            ? { hasMore: false, items: [pdf] }
            : { hasMore: true, items: [csv], nextCursor: 'c1' },
        );
      }),
    );
    const options = featuresLinkedToReleaseQueryOptions('release-1-4-0');

    await expect(options.queryFn(signal())).resolves.toEqual({
      hasMore: false,
      items: [csv, pdf],
    });
    expect(asked).toEqual([
      { limit: '200', release: 'release-1-4-0' },
      { cursor: 'c1', limit: '200', release: 'release-1-4-0' },
    ]);
  });

  it('has a key of its own, with the Release in it, which the invalidation of the list reaches', () => {
    const { queryKey } = featuresLinkedToReleaseQueryOptions('seats');
    const client = new QueryClient();
    client.setQueryData(queryKey, { hasMore: false, items: [] });

    expect(queryKey).toEqual(
      listFeaturesQueryKey({ query: { release: 'seats' } }),
    );
    expect(queryKey).not.toEqual(
      featuresLinkedToFlagQueryOptions('seats').queryKey,
    );
    expect(queryKey).not.toEqual(
      featuresLinkedToEntitlementQueryOptions('seats').queryKey,
    );
    expect(
      client.getQueryCache().findAll({ queryKey: listFeaturesQueryKey() }),
    ).toHaveLength(1);
  });
});
