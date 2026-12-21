import { QueryClient } from '@tanstack/react-query';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import {
  listFeatureLinkedEntitlementsQueryKey,
  listFeatureLinkedFlagsQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import {
  handleListFeatureLinkedEntitlements,
  handleListFeatureLinkedFlags,
} from '@/api-client/msw.gen';
import {
  buildFeatureEntitlementLink,
  buildFeatureFlagLink,
} from '../../../../../e2e/app/_support/fixtures';
import {
  featureLinkedEntitlementsQueryOptions,
  featureLinkedFlagsQueryOptions,
} from '../feature-link-query-options';

// What the query function is called with: its key, which the generated read takes its request from.
const context = (queryKey: readonly unknown[]) =>
  ({ queryKey, signal: new AbortController().signal }) as never;
const link = buildFeatureFlagLink({ flag: { slug: 'new-dashboard' } });

describe('featureLinkedFlagsQueryOptions', () => {
  it('has a key of the Feature and of whether the ended links are read, which the prefix of the Feature reaches', () => {
    const live = featureLinkedFlagsQueryOptions('csv-export').queryKey;
    const all = featureLinkedFlagsQueryOptions('csv-export', true).queryKey;

    expect(live).toEqual(
      listFeatureLinkedFlagsQueryKey({
        path: { featureSlug: 'csv-export' },
        query: { includeEnded: false },
      }),
    );
    expect(all).not.toEqual(live);
    expect(featureLinkedFlagsQueryOptions('pdf-export').queryKey).not.toEqual(live);
    const client = new QueryClient();
    client.setQueryData(live, []);
    client.setQueryData(all, []);
    client.setQueryData(featureLinkedFlagsQueryOptions('pdf-export').queryKey, []);

    expect(
      client.getQueryCache().findAll({
        queryKey: listFeatureLinkedFlagsQueryKey({
          path: { featureSlug: 'csv-export' },
        }),
      }),
    ).toHaveLength(2);
  });

  it('reads the array of the links of the Feature, asking for the ended ones only when told to', async () => {
    const asked: Array<[string, string | null]> = [];
    server.use(
      handleListFeatureLinkedFlags(({ params, request }) => {
        asked.push([
          String(params.featureSlug),
          new URL(request.url).searchParams.get('includeEnded'),
        ]);

        return HttpResponse.json([link]);
      }),
    );

    await expect(
      featureLinkedFlagsQueryOptions('csv-export').queryFn?.(context(featureLinkedFlagsQueryOptions('csv-export').queryKey)),
    ).resolves.toEqual([link]);
    const ended = featureLinkedFlagsQueryOptions('csv-export', true);
    await ended.queryFn?.(context(ended.queryKey));

    expect(asked).toEqual([
      ['csv-export', 'false'],
      ['csv-export', 'true'],
    ]);
  });
});

describe('featureLinkedEntitlementsQueryOptions', () => {
  it('has its own key, apart from the flags’', () => {
    expect(featureLinkedEntitlementsQueryOptions('csv-export', true).queryKey).toEqual(
      listFeatureLinkedEntitlementsQueryKey({
        path: { featureSlug: 'csv-export' },
        query: { includeEnded: true },
      }),
    );
    expect(featureLinkedEntitlementsQueryOptions('csv-export').queryKey).not.toEqual(
      featureLinkedFlagsQueryOptions('csv-export').queryKey,
    );
  });

  it('reads the array of the entitlements of the Feature', async () => {
    const seats = buildFeatureEntitlementLink({ entitlement: { slug: 'seats' } });
    server.use(
      handleListFeatureLinkedEntitlements(() => HttpResponse.json([seats])),
    );

    await expect(
      featureLinkedEntitlementsQueryOptions('csv-export').queryFn?.(context(featureLinkedEntitlementsQueryOptions('csv-export').queryKey)),
    ).resolves.toEqual([seats]);
  });
});
