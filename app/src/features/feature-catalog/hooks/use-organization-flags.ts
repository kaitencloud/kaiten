import { useQuery } from '@tanstack/react-query';
import type { FeatureFlag } from '@/api-client';
import { useMayRead } from '@/hooks/use-may-read';
import { allFeatureFlagsOptions } from '@/lib/api/all-pages-query-options';
import { OPERATION_SCOPES } from '@/lib/api/operation-scopes.gen';
import {
  type OrganizationReadState,
  organizationReadState,
} from '../utils/feature-links';

/** What the screens of a Feature know of the flags of the organization. */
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
 * The flags of the organization, read whole as the other screens that list them do, for what the
 * screens of a Feature take from them: the card of its flags, the beta stage of each flag it is
 * linked to, which the link does not carry; that card and the dialog that links a flag, the flags
 * a new link can be made to; the timeline card, the slug a flag has now, for the link of an entry
 * to a flag renamed since. The read is not retried by itself, and it is made only for a session
 * whose token holds the scope of listing flags. The cards are secondary to it: neither waits on
 * it, and each stays what it is without the flags when it fails or is refused. The dialog has
 * nothing to offer without them, so it waits, and says why when the read failed.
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
