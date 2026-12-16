import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vite-plus/test';
import { getBillingCapabilitiesQueryKey } from '@/api-client/@tanstack/react-query.gen';
import { type GrantedScopes, grantedScopesQueryKey } from '@/lib/granted-scopes';
import { billingCapabilitiesProfiles } from '../../../../e2e/app/_support/model/billing-capabilities';
import { readBillingScreenOffered } from '../queries';

function offered(
  capabilities: ReturnType<typeof billingCapabilitiesProfiles.stack>,
  scopes: GrantedScopes,
) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(getBillingCapabilitiesQueryKey(), capabilities);
  // `undefined` is no data at all for the cache; null is a token that names no scope.
  queryClient.setQueryData(grantedScopesQueryKey, scopes);

  return readBillingScreenOffered(queryClient, 'health.read');
}

describe('whether a screen of billing is offered, read by a route', () => {
  const { disabled, stack } = billingCapabilitiesProfiles;

  it('is, where billing is on and the session may read it', async () => {
    await expect(offered(stack(), ['read:billing'])).resolves.toBe(true);
    await expect(offered(stack(), null)).resolves.toBe(true);
  });

  it('is not, where billing is off or the session may not', async () => {
    await expect(offered(disabled(), ['read:billing'])).resolves.toBe(false);
    await expect(offered(stack(), ['read:customers'])).resolves.toBe(false);
  });
});
