import { useQuery } from '@tanstack/react-query';
import type { FeatureFlag } from '@/api-client';
import { allFeatureFlagsOptions } from '@/lib/api/all-pages-query-options';
import { OPERATION_SCOPES } from '@/lib/api/operation-scopes.gen';
import {
  type OrganizationReadState,
  organizationReadState,
} from '../utils/feature-links';
import { useMayRead } from './use-may-read';

/** What the card of a Feature's flags knows of the flags of the organization. */
type OrganizationFlags = {
  /** The flags, once they are read; none otherwise. */
  flags: readonly FeatureFlag[] | undefined;
  /** Why the read failed, when it did. */
  error: unknown;
  /** Asks again after a failure. */
  retry: () => void;
  state: OrganizationReadState;
};

/**
 * The flags of the organization, read whole as the other screens that list them do, for the two
 * things the card of a Feature's flags takes from them: the beta stage of each flag it is linked
 * to, which the link does not carry, and the flags a new link can be made to. The read is
 * secondary: nothing waits on it, it is not retried behind the card, and it is made only for a
 * session whose token holds the scope of listing flags. When it fails or is refused, the card
 * stays what it is without them.
 */
export function useOrganizationFlags(): OrganizationFlags {
  const { mayRead, scopesPending } = useMayRead(
    OPERATION_SCOPES.getFeatureFlags,
  );
  const { data, error, isError, refetch } = useQuery({
    ...allFeatureFlagsOptions(),
    enabled: mayRead,
    retry: false,
  });
  const state = organizationReadState({
    hasData: data !== undefined,
    isError,
    mayRead,
    scopesPending,
  });

  return {
    error,
    flags: state === 'ready' ? data?.items : undefined,
    retry: () => void refetch(),
    state,
  };
}
