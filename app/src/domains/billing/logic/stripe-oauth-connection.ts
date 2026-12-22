import type { ConnectorSettings } from '@/api-client';

/**
 * A connection made through OAuth, which an edition may offer: no key is stored, the
 * authorization Stripe granted is. The connector records which account it reaches, and
 * in which mode.
 */
export type StripeOAuthConnection = {
  accountId: string | undefined;
  livemode: boolean | undefined;
};

/**
 * The OAuth connection the Stripe connector's settings record, none for a key. The
 * connector writes `connectionKind`, `stripeAccountId` and `livemode` itself (a write
 * never sets them), and only for such a connection.
 */
export function readStripeOAuthConnection(
  stored: ConnectorSettings | null | undefined,
): StripeOAuthConnection | undefined {
  const { connectionKind, livemode, stripeAccountId } = stored?.settings ?? {};
  if (connectionKind !== 'OAUTH') {
    return undefined;
  }

  return {
    accountId:
      typeof stripeAccountId === 'string' ? stripeAccountId : undefined,
    livemode: typeof livemode === 'boolean' ? livemode : undefined,
  };
}
