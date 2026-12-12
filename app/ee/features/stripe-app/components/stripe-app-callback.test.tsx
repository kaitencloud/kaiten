import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { ConnectorState } from '@/api-client';
import { handleGetBillingCapabilities } from '@/api-client/msw.gen';
import { STRIPE_CONNECTOR_NAME } from '@/domains/billing';
import { ApiError } from '@/lib/errors';
import {
  renderWithClient,
  sessionToken,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import {
  billingCapabilitiesProfiles,
  type StripeStanding,
} from '../../../../e2e/app/_support/model/billing-capabilities';
import type { StripeAppReturn } from '../utils/stripe-app-return';
import { StripeAppCallback } from './stripe-app-callback';

const getAuthToken = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const api = vi.hoisted(() => ({
  createStripeAppAuthorization: vi.fn(),
  exchangeStripeAppAuthorization: vi.fn(),
}));

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@tanstack/react-router', async () =>
  (await import('@/test-fixtures/billing-test-support')).createRouterModule(
    vi.fn(),
  ),
);
// The operations are Cloud routes: their problem codes are not in the tables
// the mock server checks refusals against, so the calls are stood in for here.
vi.mock('../stripe-app.api', () => api);

useBillingTexts();

const AUTHORIZED: StripeAppReturn = {
  code: 'ac_1',
  outcome: 'authorized',
  state: 'st_1',
};

const CONNECTED: ConnectorState = {
  activated: true,
  available: true,
  connectorName: STRIPE_CONNECTOR_NAME,
  entitled: true,
  oauth: {
    accountId: 'acct_1Test',
    connectedAt: '2026-12-11T10:00:00Z',
    livemode: false,
    status: 'ACTIVE',
  },
} as ConnectorState;

beforeEach(() => {
  getAuthToken.mockResolvedValue(
    sessionToken(['read:organizations', 'write:organizations']),
  );
  api.exchangeStripeAppAuthorization.mockReset();
  api.exchangeStripeAppAuthorization.mockResolvedValue(CONNECTED);
  toast.success.mockReset();
  standing('appOffered');
});

function standing(state: StripeStanding) {
  server.use(
    handleGetBillingCapabilities({
      body: billingCapabilitiesProfiles.stackWithStripe(state),
    }),
  );
}

const refused = (status: number, code: string, detail: string) =>
  new ApiError({ data: { code, detail, status }, status });

function renderCallback(returned: StripeAppReturn) {
  const onConnected = vi.fn();
  renderWithClient(
    <StrictMode>
      <StripeAppCallback onConnected={onConnected} returned={returned} />
    </StrictMode>,
  );

  return onConnected;
}

describe('coming back from Stripe', () => {
  it('exchanges what Stripe sent once, though React runs the effect twice, then opens the connector', async () => {
    const onConnected = renderCallback(AUTHORIZED);

    expect(await screen.findByText('Connecting Stripe…')).toBeInTheDocument();
    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(api.exchangeStripeAppAuthorization).toHaveBeenCalledTimes(1);
    expect(api.exchangeStripeAppAuthorization).toHaveBeenCalledWith(
      'ac_1',
      'st_1',
    );
    expect(toast.success).toHaveBeenCalledWith('Stripe connected.');
  });

  it('asks to delete the key the app replaced, which Kaiten cannot', async () => {
    standing('keyConnectedAppOffered');
    // The exchange connects through the app: what the capabilities say once
    // refreshed. Where Stripe stood before is what tells of the key.
    api.exchangeStripeAppAuthorization.mockImplementation(async () => {
      standing('appConnected');

      return CONNECTED;
    });
    const onConnected = renderCallback(AUTHORIZED);

    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(toast.success).toHaveBeenCalledWith('Stripe connected.', {
      description:
        'Kaiten no longer uses the restricted key: delete it in Stripe, under Developers → API keys.',
    });
  });

  it('says nothing changed when the person left Stripe without allowing the app, and sends nothing', async () => {
    const onConnected = renderCallback({ outcome: 'declined' });

    expect(
      await screen.findByText(
        'You left Stripe without allowing Kaiten’s access. Nothing has changed.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Back to the Stripe connector' }),
    ).toHaveAttribute('href', '/integrations/connectors/stripe');
    expect(api.exchangeStripeAppAuthorization).not.toHaveBeenCalled();
    expect(onConnected).not.toHaveBeenCalled();
  });

  it('shows a refusal in the API’s words, with the way back to start again', async () => {
    api.exchangeStripeAppAuthorization.mockRejectedValue(
      refused(
        422,
        'ExchangeConnectorAuthorization.StateInvalid',
        'the authorization is unknown, used or expired: start the connection again',
      ),
    );
    const onConnected = renderCallback(AUTHORIZED);

    expect(
      await screen.findByText(
        'the authorization is unknown, used or expired: start the connection again',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Stripe was not connected')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Back to the Stripe connector' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/stays installed in that Stripe account/),
    ).toBeNull();
    expect(onConnected).not.toHaveBeenCalled();
  });

  it('says the app stays installed when the refusal came once Stripe had accepted the code', async () => {
    api.exchangeStripeAppAuthorization.mockRejectedValue(
      refused(
        409,
        'ExchangeConnectorAuthorization.AccountInUse',
        'another organization is connected to this Stripe account in this mode',
      ),
    );
    renderCallback(AUTHORIZED);

    expect(
      await screen.findByText(
        'Kaiten’s app stays installed in that Stripe account: you can uninstall it from Stripe.',
      ),
    ).toBeInTheDocument();
  });

  it('asks again with the same code when Stripe could not be reached', async () => {
    api.exchangeStripeAppAuthorization
      .mockRejectedValueOnce(
        refused(
          503,
          'ExchangeConnectorAuthorization.ProviderUnavailable',
          'Stripe could not be reached to complete the connection; retry in a moment',
        ),
      )
      .mockResolvedValueOnce(CONNECTED);
    const onConnected = renderCallback(AUTHORIZED);

    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(onConnected).toHaveBeenCalledTimes(1));
    expect(api.exchangeStripeAppAuthorization).toHaveBeenCalledTimes(2);
    expect(api.exchangeStripeAppAuthorization).toHaveBeenLastCalledWith(
      'ac_1',
      'st_1',
    );
  });
});
