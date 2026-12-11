import type { ConnectorState } from '@/api-client';
import { client } from '@/api-client/client.gen';
import { STRIPE_CONNECTOR_NAME } from '@/domains/billing';

// The two operations that connect Stripe through Kaiten's Stripe App are Cloud
// edition routes (api/ee/internal/stripeapp): the public OpenAPI does not
// describe them, so the generated client has no function for them. They go
// through the shared client all the same, for its base URL, its bearer token
// and its ApiError. Both take the scope of a settings write.

const path = { connectorName: STRIPE_CONNECTOR_NAME } as const;
const json = { 'Content-Type': 'application/json' } as const;

/** Where to send the person to authorize Kaiten's app, and until when that link holds. */
export type StripeAppAuthorization = {
  /** Stripe's page that installs the app, carrying a state of a single use. */
  authorizeUrl: string;
  expiresAt: string;
};

/**
 * Starts a connection: `CreateConnectorAuthorization`, 201. The link reaches an
 * account in the mode asked for and holds for ten minutes. It changes nothing of
 * the connection.
 */
export async function createStripeAppAuthorization(livemode: boolean) {
  const response = await client.post<
    { 201: StripeAppAuthorization },
    unknown,
    true
  >({
    url: '/connectors/{connectorName}/oauth/authorization',
    path,
    body: { livemode },
    headers: json,
    throwOnError: true,
  });

  return response.data;
}

/**
 * Completes it with what Stripe's redirect carried: `ExchangeConnectorAuthorization`,
 * 200, with the connector's state once connected. A state is good for one exchange.
 */
export async function exchangeStripeAppAuthorization(
  code: string,
  state: string,
) {
  const response = await client.post<{ 200: ConnectorState }, unknown, true>({
    url: '/connectors/{connectorName}/oauth/exchange',
    path,
    body: { code, state },
    headers: json,
    throwOnError: true,
  });

  return response.data;
}
