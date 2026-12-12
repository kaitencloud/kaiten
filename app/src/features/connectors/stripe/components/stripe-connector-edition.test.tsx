import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { ConnectorSettings } from '@/api-client';
import { handleGetBillingCapabilities } from '@/api-client/msw.gen';
import { STRIPE_CONNECTOR_NAME } from '@/domains/billing';
import {
  renderWithClient,
  sessionToken,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import {
  billingCapabilitiesProfiles,
  type StripeStanding,
} from '../../../../../e2e/app/_support/model/billing-capabilities';
import { StripeConnectorDetail } from './stripe-connector-detail';

const getAuthToken = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));
// The places the page leaves for the edition, filled with stand-ins that say
// what they were given: whatever the edition the test runs in.
vi.mock('@/lib/edition', () => ({
  edition: {
    stripeConnector: {
      Connect: () => <p data-testid="edition-connect" />,
      Reconnect: ({ livemode }: { livemode: boolean | undefined }) => (
        <p data-livemode={String(livemode)} data-testid="edition-reconnect" />
      ),
    },
  },
}));

useBillingTexts();

beforeEach(() => {
  getAuthToken.mockResolvedValue(
    sessionToken(['read:organizations', 'write:organizations']),
  );
});

function standing(state: StripeStanding) {
  server.use(
    handleGetBillingCapabilities({
      body: billingCapabilitiesProfiles.stackWithStripe(state),
    }),
  );
}

/** A connection made through the Stripe App, to a live account. */
const throughApp: ConnectorSettings = {
  configured: true,
  connector_name: STRIPE_CONNECTOR_NAME,
  settings: {
    autoFinalize: true,
    automaticTax: false,
    connectionKind: 'OAUTH',
    livemode: true,
    stripeAccountId: 'acct_1Live',
    taxBehavior: 'EXCLUSIVE',
  },
};

describe('the places the Stripe page leaves for the edition', () => {
  it('leaves one above the connection, for another way to connect', async () => {
    standing('appOffered');
    renderWithClient(<StripeConnectorDetail stripeSettings={null} />);

    const connect = await screen.findByTestId('edition-connect');
    const card = screen.getByTestId('stripe-settings');

    expect(
      connect.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('leaves one in the notice of a lost connection, given the mode it reached', async () => {
    standing('appLost');
    renderWithClient(<StripeConnectorDetail stripeSettings={throughApp} />);

    const notice = await screen.findByTestId('stripe-lost');
    const reconnect = screen.getByTestId('edition-reconnect');

    expect(notice).toContainElement(reconnect);
    expect(reconnect).toHaveAttribute('data-livemode', 'true');
  });

  it('asks for no reconnection while the connection works', async () => {
    standing('appConnected');
    renderWithClient(<StripeConnectorDetail stripeSettings={throughApp} />);

    await screen.findByTestId('edition-connect');
    expect(screen.queryByTestId('edition-reconnect')).toBeNull();
  });
});
