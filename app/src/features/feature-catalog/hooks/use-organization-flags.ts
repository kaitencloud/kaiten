import { useQuery } from '@tanstack/react-query';
import { useGrantedScopes } from '@/hooks/use-granted-scopes';
import { allFeatureFlagsOptions } from '@/lib/api/all-pages-query-options';
import { OPERATION_SCOPES } from '@/lib/api/operation-scopes.gen';
import { hasScope } from '@/lib/granted-scopes';
import type { FeatureFlag } from '@/api-client';

/** What the card of a Feature's flags knows of the flags of the organization. */
type OrganizationFlags = {
  /** The flags, once they are read; none otherwise. */
  flags: readonly FeatureFlag[] | undefined;
  /** Asks again after a failure. */
  retry: () => void;
  /**
   * `needsScope`: the session may not read flags, so none is asked for. `loading` and `failed`
   * are the read on its way and refused. `ready`: the flags are here, there may be none.
   */
  state: 'failed' | 'loading' | 'needsScope' | 'ready';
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
  const { isPending: scopesPending, scopes } = useGrantedScopes();
  const mayRead =
    !scopesPending &&
    OPERATION_SCOPES.getFeatureFlags.every((scope) => hasScope(scopes, scope));
  const { data, isError, refetch } = useQuery({
    ...allFeatureFlagsOptions(),
    enabled: mayRead,
    retry: false,
  });
  const retry = () => void refetch();

  if (!scopesPending && !mayRead) {
    return { flags: undefined, retry, state: 'needsScope' };
  }
  if (data) {
    return { flags: data.items, retry, state: 'ready' };
  }

  return { flags: undefined, retry, state: isError ? 'failed' : 'loading' };
}
