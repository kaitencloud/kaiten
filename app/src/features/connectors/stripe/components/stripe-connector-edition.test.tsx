import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw/http';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type {
  ConnectorSettings,
  ConnectorSettingsWritable,
} from '@/api-client';
import {
  handleGetBillingCapabilities,
  handleUpdateConnectorSettings,
} from '@/api-client/msw.gen';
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
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));
vi.mock('sonner', () => ({ toast }));
// The places the page leaves for the edition, filled with stand-ins that say
// what they were given: whatever the edition the test runs in. The words are
// keys no locale holds, which the test's i18n answers as they are.
vi.mock('@/lib/edition', () => ({
  edition: {
    stripeConnector: {
      Connect: () => <p data-testid="edition-connect" />,
      Reconnect: ({ livemode }: { livemode: boolean | undefined }) => (
        <p data-livemode={String(livemode)} data-testid="edition-reconnect" />
      ),
      oauthWording: {
        settingsDescription: 'Edition.settingsDescription',
        keyPlaceholder: 'Edition.keyPlaceholder',
        keyReplaced: 'Edition.keyReplaced',
        disconnectDescription: 'Edition.disconnectDescription',
        lostDescription: 'Edition.lostDescription',
      },
    },
  },
}));

useBillingTexts();

beforeEach(() => {
  getAuthToken.mockResolvedValue(
    sessionToken(['read:organizations', 'write:organizations']),
  );
  toast.success.mockReset();
});

function standing(state: StripeStanding) {
  server.use(
    handleGetBillingCapabilities({
      body: billingCapabilitiesProfiles.stackWithStripe(state),
    }),
  );
}

/** A connection made through OAuth, to a live account. */
const throughOAuth: ConnectorSettings = {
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
    renderWithClient(<StripeConnectorDetail stripeSettings={throughOAuth} />);

    const notice = await screen.findByTestId('stripe-lost');
    const reconnect = screen.getByTestId('edition-reconnect');

    expect(notice).toContainElement(reconnect);
    expect(reconnect).toHaveAttribute('data-livemode', 'true');
  });

  it('asks for no reconnection while the connection works', async () => {
    standing('appConnected');
    renderWithClient(<StripeConnectorDetail stripeSettings={throughOAuth} />);

    await screen.findByTestId('edition-connect');
    expect(screen.queryByTestId('edition-reconnect')).toBeNull();
  });
});

describe('the words the edition gives for a connection made through OAuth', () => {
  it('describe the connection, the stored authorization and the way out', async () => {
    standing('appConnected');
    renderWithClient(<StripeConnectorDetail stripeSettings={throughOAuth} />);

    expect(
      await screen.findByText('Edition.settingsDescription'),
    ).toBeInTheDocument();
    expect(
      await screen.findByLabelText(/Restricted API key/),
    ).toHaveAttribute('placeholder', 'Edition.keyPlaceholder');

    await userEvent.click(
      await screen.findByRole('button', { name: 'Disconnect' }),
    );
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(
      'Edition.disconnectDescription',
    );
  });

  it('say what a key typed over the connection leaves to do', async () => {
    standing('appConnected');
    server.use(
      handleUpdateConnectorSettings(async ({ params, request }) => {
        const body = (await request.json()) as ConnectorSettingsWritable;
        return HttpResponse.json({
          configured: true,
          connector_name: params.connectorName,
          settings: { ...body.settings, stripeSecretKey: '***' },
        });
      }),
    );
    renderWithClient(<StripeConnectorDetail stripeSettings={throughOAuth} />);

    const field = await screen.findByLabelText(/Restricted API key/);
    await waitFor(() => expect(field).toBeEnabled());
    await userEvent.type(field, 'rk_live_key');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Stripe settings saved.', {
        description: 'Edition.keyReplaced',
      }),
    );
  });

  it('say the connection was lost', async () => {
    standing('appLost');
    renderWithClient(<StripeConnectorDetail stripeSettings={throughOAuth} />);

    expect(await screen.findByTestId('stripe-lost')).toHaveTextContent(
      'Edition.lostDescription',
    );
  });
});
