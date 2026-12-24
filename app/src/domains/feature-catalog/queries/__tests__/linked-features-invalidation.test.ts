import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vite-plus/test';
import {
  getFeatureQueryKey,
  listFeatureHistoryInfiniteQueryKey,
  listFeatureHistoryQueryKey,
  listFeatureLinkedEntitlementsQueryKey,
  listFeatureLinkedFlagsQueryKey,
  listFeatureLinkedReleasesQueryKey,
  listFeaturesQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import {
  featuresLinkedToFlagQueryOptions,
  invalidateFeaturesOfDeletedObject,
} from '..';

// A flag, an entitlement or a Release deleted from the console ends its links. The pages of the Features that
// held them are not the page the deletion was made from, so what they read must be marked stale.

const reads = {
  entitlementsOfCsv: listFeatureLinkedEntitlementsQueryKey({
    path: { featureSlug: 'csv-export' },
    query: { includeEnded: false },
  }),
  entitlementsOfCsvWithEnded: listFeatureLinkedEntitlementsQueryKey({
    path: { featureSlug: 'csv-export' },
    query: { includeEnded: true },
  }),
  entitlementsOfPdf: listFeatureLinkedEntitlementsQueryKey({
    path: { featureSlug: 'pdf-export' },
    query: { includeEnded: false },
  }),
  featureItself: getFeatureQueryKey({ path: { featureSlug: 'csv-export' } }),
  featuresOfFlag: featuresLinkedToFlagQueryOptions('checkout-gate').queryKey,
  featuresOfOtherFlag: listFeaturesQueryKey({ query: { flag: 'other-flag' } }),
  featuresOfRelease: listFeaturesQueryKey({
    query: { release: 'release-1-4-0' },
  }),
  featuresOfSeats: listFeaturesQueryKey({ query: { entitlement: 'seats' } }),
  flagsOfCsv: listFeatureLinkedFlagsQueryKey({
    path: { featureSlug: 'csv-export' },
    query: { includeEnded: false },
  }),
  flagsOfPdf: listFeatureLinkedFlagsQueryKey({
    path: { featureSlug: 'pdf-export' },
    query: { includeEnded: true },
  }),
  historyOfCsv: listFeatureHistoryInfiniteQueryKey({
    path: { featureSlug: 'csv-export' },
  }),
  historyOfPdf: listFeatureHistoryQueryKey({
    path: { featureSlug: 'pdf-export' },
  }),
  releasesOfCsv: listFeatureLinkedReleasesQueryKey({
    path: { featureSlug: 'csv-export' },
    query: { includeEnded: false },
  }),
  releasesOfPdf: listFeatureLinkedReleasesQueryKey({
    path: { featureSlug: 'pdf-export' },
    query: { includeEnded: true },
  }),
  wholeList: listFeaturesQueryKey(),
};

function cacheOf() {
  const client = new QueryClient();
  for (const key of Object.values(reads)) {
    client.setQueryData(key, []);
  }

  return client;
}

const staleOf = (client: QueryClient) =>
  Object.entries(reads)
    .filter(([, key]) => client.getQueryState(key)?.isInvalidated)
    .map(([name]) => name)
    .sort();

describe('invalidateFeaturesOfDeletedObject', () => {
  it('marks stale, for a deleted flag, the links of every Feature to flags, their history and the Features of the flag', async () => {
    const client = cacheOf();

    await invalidateFeaturesOfDeletedObject(client, { flag: 'checkout-gate' });

    expect(staleOf(client)).toEqual(
      [
        'featuresOfFlag',
        'flagsOfCsv',
        'flagsOfPdf',
        'historyOfCsv',
        'historyOfPdf',
      ].sort(),
    );
  });

  it('marks stale, for a deleted entitlement, the links of every Feature to entitlements, their history and the Features of the entitlement', async () => {
    const client = cacheOf();

    await invalidateFeaturesOfDeletedObject(client, { entitlement: 'seats' });

    expect(staleOf(client)).toEqual(
      [
        'entitlementsOfCsv',
        'entitlementsOfCsvWithEnded',
        'entitlementsOfPdf',
        'featuresOfSeats',
        'historyOfCsv',
        'historyOfPdf',
      ].sort(),
    );
  });

  it('marks stale, for a deleted Release, the Releases of every Feature, their history and the Features of the Release, and no read of another kind', async () => {
    const client = cacheOf();

    await invalidateFeaturesOfDeletedObject(client, {
      release: 'release-1-4-0',
    });

    expect(staleOf(client)).toEqual(
      [
        'featuresOfRelease',
        'historyOfCsv',
        'historyOfPdf',
        'releasesOfCsv',
        'releasesOfPdf',
      ].sort(),
    );
  });

  it('leaves the Feature itself, the whole list and the Features of other objects as they are', async () => {
    const client = cacheOf();

    await invalidateFeaturesOfDeletedObject(client, { flag: 'checkout-gate' });

    for (const name of [
      'featureItself',
      'featuresOfOtherFlag',
      'featuresOfSeats',
      'wholeList',
    ] as const) {
      expect(client.getQueryState(reads[name])?.isInvalidated, name).toBe(
        false,
      );
    }
  });
});
