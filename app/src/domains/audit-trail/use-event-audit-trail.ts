import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useGrantedScopes } from '@/hooks/use-granted-scopes';
import type { ApiScope } from '@/lib/api/scopes.gen';
import { hasScope } from '@/lib/granted-scopes';
import type { GlobalAuditEntry } from './audit-trail.types';
import { eventAuditTrailQueryOptions } from './queries/event-audit-trail.query-options';

/**
 * The scopes `organizationAuditTrails` needs: the API refuses the whole document
 * to a session without `read:organizations`.
 */
export const AUDIT_TRAIL_READ_SCOPES = [
  'read:organizations',
] as const satisfies readonly ApiScope[];

export type AuditTrailAccess = {
  /** Whether the session holds the scopes the audit trail needs, as far as its token says. */
  allowed: boolean;
  /** Whether the token is still being read, so that `allowed` is not an answer yet. */
  isPending: boolean;
};

/**
 * Whether the signed-in session may read the organization's audit trail. False
 * while the token is being read; true when the token does not say which scopes it
 * carries, and a refusal of the API is the answer.
 */
export function useAuditTrailAccess(): AuditTrailAccess {
  const { isPending, scopes } = useGrantedScopes();

  return {
    allowed:
      !isPending &&
      AUDIT_TRAIL_READ_SCOPES.every((scope) => hasScope(scopes, scope)),
    isPending,
  };
}

/**
 * The entries of one event name: not yet, not at all, or the entries.
 * `unavailable` is one state for a session without `read:organizations`, a
 * refusal and a failure, for a page that draws without the journal and shows no
 * error.
 */
export type EventAuditTrail =
  | { status: 'pending' }
  | { status: 'unavailable' }
  | { status: 'ready'; entries: GlobalAuditEntry[] };

const PENDING: EventAuditTrail = { status: 'pending' };
const UNAVAILABLE: EventAuditTrail = { status: 'unavailable' };

/**
 * Every entry of the organization's trail for one event name
 * (`eventAuditTrailQueryOptions`): one request per name, so a page that follows
 * several events calls this once for each. Nothing is sent unless the session may
 * read the audit trail, and a refusal is not retried. A read that fails after one
 * has succeeded keeps the last entries.
 */
export function useEventAuditTrail(eventName: string): EventAuditTrail {
  const { allowed, isPending: isTokenPending } = useAuditTrailAccess();
  const { data, isError } = useQuery({
    ...eventAuditTrailQueryOptions(eventName),
    enabled: allowed,
    retry: false,
    retryOnMount: false,
  });
  const ready = useMemo<EventAuditTrail | null>(
    () => (data ? { status: 'ready', entries: data } : null),
    [data],
  );

  if (isTokenPending) {
    return PENDING;
  }
  if (!allowed) {
    return UNAVAILABLE;
  }

  return ready ?? (isError ? UNAVAILABLE : PENDING);
}
