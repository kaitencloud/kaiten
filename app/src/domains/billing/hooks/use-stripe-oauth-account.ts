import { useQuery } from '@tanstack/react-query';
import { readStripeOAuthConnection } from '../logic/stripe-oauth-connection';
import { stripeSettingsQueryOptions } from '../queries/stripe-settings-query-options';
import { useActionAccess } from './use-can-perform';

export type StripeOAuthAccount = {
  /** The account the OAuth connection reaches; none for a key, or when it cannot be read. */
  accountId: string | undefined;
  /** Whether it is still being read, so that a link built from it would change. */
  isPending: boolean;
};

/**
 * The Stripe account an OAuth connection reaches, which a link into Stripe's dashboard
 * opens (`getStripeDashboardUrl`): one Dashboard login may reach several accounts. It is
 * read from the connector's settings, which name it, only when `throughOAuth` says the
 * connection was made that way (`connectionKind` of the billing capabilities), and only
 * for a session that may read them. A session that may not, or a read that fails, has no
 * account, and the link opens in whichever account is current, as for a key.
 */
export function useStripeOAuthAccount(
  throughOAuth: boolean,
): StripeOAuthAccount {
  const access = useActionAccess('connector.settings.read');
  const enabled = throughOAuth && access.allowed;
  const settings = useQuery({ ...stripeSettingsQueryOptions, enabled });

  return {
    accountId: enabled
      ? readStripeOAuthConnection(settings.data)?.accountId
      : undefined,
    isPending:
      throughOAuth && (access.isPending || (enabled && settings.isPending)),
  };
}
