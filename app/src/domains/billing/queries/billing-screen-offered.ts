import type { QueryClient } from '@tanstack/react-query';
import { grantedScopesQueryOptions } from '@/lib/granted-scopes';
import { type BillingAction, canPerformAction } from '../logic';
import { readBillingGate } from './billing-capabilities';

/**
 * What `useBillingScreenOffered` answers, for a route that has to know before it
 * draws: billing is on, and the scopes of the session cover `action`. It never
 * throws. A token that cannot be read leaves its scopes unknown, and the API decides.
 */
export async function readBillingScreenOffered(
  queryClient: QueryClient,
  action: BillingAction,
): Promise<boolean> {
  const [gate, scopes] = await Promise.all([
    readBillingGate(queryClient),
    queryClient.ensureQueryData(grantedScopesQueryOptions).catch(() => null),
  ]);

  return gate.available && canPerformAction(scopes, action);
}
