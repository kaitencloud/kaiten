import { useQuery } from '@tanstack/react-query';
import type { Feature } from '@/api-client';
import { useGrantedScopes } from '@/hooks/use-granted-scopes';
import type {
  allFeaturesLinkedToOptions,
  FeaturesLinkedQuery,
} from '@/lib/api/all-pages-query-options';
import { OPERATION_SCOPES } from '@/lib/api/operation-scopes.gen';
import { hasScope } from '@/lib/granted-scopes';
import { linkedObjectOf } from '../logic/linked-object';
import {
  featuresLinkedToEntitlementQueryOptions,
  featuresLinkedToFlagQueryOptions,
  featuresLinkedToReleaseQueryOptions,
} from '../queries';

/** What narrows the Features to read: the slug of a flag, of an entitlement or of a Release. */
export type LinkedFeaturesFilter = FeaturesLinkedQuery;

/** What a screen has to say about the Features linked to its object. */
export type LinkedFeaturesReading = {
  /** What the failed read threw, for the state `failed`. */
  error: unknown;
  /** The Features once they are read, in the order the API lists them. */
  features: readonly Feature[];
  /** Asks again after a failure. */
  retry: () => void;
  /**
   * `needsScope`: the session may not list Features, so none is asked for. `loading` and `failed`
   * are the read on its way and refused. `ready` holds the Features, which may be none.
   */
  state: 'failed' | 'loading' | 'needsScope' | 'ready';
};

const NO_FEATURES: readonly Feature[] = [];

function optionsOf(
  filter: LinkedFeaturesFilter,
): ReturnType<typeof allFeaturesLinkedToOptions> {
  const { kind, slug } = linkedObjectOf(filter);
  switch (kind) {
    case 'entitlement':
      return featuresLinkedToEntitlementQueryOptions(slug);
    case 'flag':
      return featuresLinkedToFlagQueryOptions(slug);
    case 'release':
      return featuresLinkedToReleaseQueryOptions(slug);
  }
}

/**
 * The Features linked to a flag, to an entitlement or to a Release, for the page of that object.
 * They are secondary data: nothing waits on them, a failure stays in the card that shows them,
 * and the read is made only for a session whose token holds the scope of listing Features, which
 * a token made for flags, for entitlements or for releases alone does not. A session whose token
 * does not say what it holds is let through, and the API has the last word.
 */
export function useLinkedFeatures(
  filter: LinkedFeaturesFilter,
): LinkedFeaturesReading {
  const { isPending: scopesPending, scopes } = useGrantedScopes();
  const mayRead =
    !scopesPending &&
    OPERATION_SCOPES.listFeatures.every((scope) => hasScope(scopes, scope));
  const { data, error, isError, refetch } = useQuery({
    ...optionsOf(filter),
    enabled: mayRead,
    retry: false,
  });
  const retry = () => void refetch();

  if (!scopesPending && !mayRead) {
    return { error: null, features: NO_FEATURES, retry, state: 'needsScope' };
  }
  if (data) {
    return { error: null, features: data.items, retry, state: 'ready' };
  }

  return {
    error,
    features: NO_FEATURES,
    retry,
    state: isError ? 'failed' : 'loading',
  };
}
