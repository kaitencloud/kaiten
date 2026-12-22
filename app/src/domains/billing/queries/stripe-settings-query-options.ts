import { queryOptions } from '@tanstack/react-query';
import { getConnectorSettings } from '@/api-client';
import { getConnectorSettingsQueryKey } from '@/api-client/@tanstack/react-query.gen';
import { isNotFoundError } from '@/lib/errors';
import { STRIPE_CONNECTOR_NAME } from '../logic/billing-providers';

const path = { connectorName: STRIPE_CONNECTOR_NAME } as const;

/**
 * The settings of the Stripe connector, key redacted, or `null` when nothing is
 * stored: an organization that never saved any reads `configured: false` with
 * empty settings, which is the state of a connector not yet connected and not a
 * failure. A connector the deployment has not registered answers 404, which reads
 * the same way. Any other refusal is thrown.
 * It keeps the generated key, so that connecting and disconnecting refresh it
 * (`invalidateBillingProviderQueries`). The connector's page reads it, and a screen
 * that links into the account an OAuth connection reaches (`useStripeOAuthAccount`).
 */
export const stripeSettingsQueryOptions = queryOptions({
  queryKey: getConnectorSettingsQueryKey({ path }),
  queryFn: async ({ signal }) => {
    try {
      const { data } = await getConnectorSettings({
        path,
        signal,
        throwOnError: true,
      });

      return data?.configured ? data : null;
    } catch (error) {
      if (isNotFoundError(error)) {
        return null;
      }
      throw error;
    }
  },
  retry: false,
});
