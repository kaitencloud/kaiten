import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { GraphQLRequestError } from '@/lib/graphql-client';
import { licenseMatrixAddonGrantsQueryOptions } from '../license-matrix-query-options';

const request = vi.hoisted(() => vi.fn());

vi.mock('@/lib/graphql-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/graphql-client')>()),
  graphqlClient: { request },
}));

/** A refusal of the field, as the GraphQL endpoint answers one. */
const refusal = (code: string) =>
  new GraphQLRequestError([{ extensions: { code }, message: 'refused' }]);

/** The next request fails with `error`. */
const refuse = (error: Error) =>
  request.mockImplementation(async () => {
    throw error;
  });

const read = () =>
  new QueryClient().fetchQuery(licenseMatrixAddonGrantsQueryOptions({ key: 'pro', versionSlug: 'pro' }));

describe('licenseMatrixAddonGrantsQueryOptions', () => {
  beforeEach(() => {
    request.mockReset();
  });

  it('answers the grants it read', async () => {
    request.mockResolvedValue({ license: { addonGrants: [] } });

    await expect(read()).resolves.toEqual({ grants: [], readable: true });
  });

  it.each(['Billing.Disabled', 'Billing.NotEntitled'])(
    'reads %s as billing off: an answer, not a failure',
    async (code) => {
      refuse(refusal(code));

      await expect(read()).resolves.toEqual({
        readable: false,
        reason: 'BILLING_OFF',
      });
    },
  );

  it('reads a missing scope as unreadable', async () => {
    refuse(refusal('Auth.MissingScope'));

    await expect(read()).resolves.toEqual({
      readable: false,
      reason: 'NO_SCOPE',
    });
  });

  it.each(['Billing.EntitlementCheckUnavailable', 'Test.Unexpected'])(
    'fails on %s, which says nothing of whether billing is on',
    async (code) => {
      const error = refusal(code);
      refuse(error);

      await expect(read()).rejects.toBe(error);
    },
  );

  it('fails on a network error', async () => {
    const error = new TypeError('Failed to fetch');
    refuse(error);

    await expect(read()).rejects.toBe(error);
  });
});
