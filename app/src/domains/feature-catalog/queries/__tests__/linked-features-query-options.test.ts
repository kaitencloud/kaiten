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
} from '..';

// The Features a flag serves and the Features an entitlement is linked to, read whole, for the pages
// of the flag and of the entitlement.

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
