import { useQuery } from '@tanstack/react-query';
import type { Entitlement } from '@/api-client';
import { useMayRead } from '@/hooks/use-may-read';
import { allEntitlementsOptions } from '@/lib/api/all-pages-query-options';
import { OPERATION_SCOPES } from '@/lib/api/operation-scopes.gen';
import {
  type OrganizationReadState,
  organizationReadState,
} from '../utils/feature-links';

/** What the card of a Feature's entitlements knows of the entitlements of the organization. */
type OrganizationEntitlements = {
  /** The entitlements, once they are read; none otherwise. */
  entitlements: readonly Entitlement[] | undefined;
  /** Why the read failed, when it did. */
  error: unknown;
  /** Asks again after a failure. */
  retry: () => void;
  state: OrganizationReadState;
};

/**
 * The entitlements of the organization, read whole as the other screens that list them do, for
 * the entitlements a new link can be made to. The read is secondary: nothing waits on it, it is not
 * retried behind the card, and it is made only for a session whose token holds the scope of
 * listing entitlements. When it fails or is refused, the card stays what it is without them.
 */
export function useOrganizationEntitlements(): OrganizationEntitlements {
  const { mayRead, scopesPending } = useMayRead(
    OPERATION_SCOPES.listEntitlements,
  );
  const { data, error, isError, refetch } = useQuery({
    ...allEntitlementsOptions(),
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
    entitlements: state === 'ready' ? data?.items : undefined,
    retry: () => void refetch(),
    state,
  };
}
