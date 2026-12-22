import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { ConnectorState } from '@/api-client';
import { handleGetBillingCapabilities } from '@/api-client/msw.gen';
import { STRIPE_CONNECTOR_NAME, useActionAccess } from '@/domains/billing';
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
const leaveForStripe = vi.hoisted(() => vi.fn());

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
vi.mock('../utils/leave-for-stripe', () => ({ leaveForStripe }));

useBillingTexts();

const AUTHORIZED: StripeAppReturn = {
  code: 'ac_1',
  outcome: 'authorized',
  state: 'st_1',
};

const AUTHORIZE_URL =
  'https://marketplace.stripe.com/oauth/v2/authorize?client_id=ca_1&state=st_2';

const INSTALLED_NOT_CONNECTED =
  'Kaiten’s app is installed in your Stripe account, but it is not connected to this organization. Connect again: Stripe asks you to confirm the account, and Kaiten completes the connection.';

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
  api.createStripeAppAuthorization.mockReset();
  api.createStripeAppAuthorization.mockResolvedValue({
    authorizeUrl: AUTHORIZE_URL,
    expiresAt: '2026-12-22T10:10:00Z',
  });
  leaveForStripe.mockReset();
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

/** Says when what the session may do is known: a button it may not use is judged after. */
function ScopesRead() {
  const { isPending } = useActionAccess('connector.settings.update');

  return isPending ? null : <p>scopes read</p>;
}

const connectAgain = () =>
  screen.findByRole('button', { name: 'Connect again' });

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

  it('says nothing changed when nothing came back to connect, and sends nothing', async () => {
    renderCallback({ outcome: 'nothing' });

    expect(
      await screen.findByText(
        'Stripe sent nothing back to connect. Nothing has changed.',
      ),
    ).toBeInTheDocument();
    expect(api.exchangeStripeAppAuthorization).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Connect again' })).toBeNull();
  });

  it('shows a refusal in the API’s words, with the way back to start again', async () => {
    api.exchangeStripeAppAuthorization.mockRejectedValue(
      refused(
        400,
        'ExchangeConnectorAuthorization.InvalidConnectorName',
        'the connector name is not valid',
      ),
    );
    const onConnected = renderCallback(AUTHORIZED);

    expect(
      await screen.findByText('the connector name is not valid'),
    ).toBeInTheDocument();
    expect(screen.getByText('Stripe was not connected')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Back to the Stripe connector' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Connect again' })).toBeNull();
    expect(
      screen.queryByText(/stays installed in that Stripe account/),
    ).toBeNull();
    expect(onConnected).not.toHaveBeenCalled();
  });

  // Stripe issued the code, so the app is installed: a refusal Kaiten decides
  // as the exchange starts leaves it so.
  it.each([
    [
      'the licence',
      403,
      'NotEntitled',
      'the connector is not included in the license of this organization',
    ],
    [
      'the active-connector limit',
      409,
      'EntitlementLimitReached',
      'Active connector limit reached for this organization',
    ],
    [
      'the mode no longer offered',
      422,
      'OAuthNotOffered',
      'this deployment does not offer to connect this connector through OAuth in that mode',
    ],
  ] as const)(
    'says the app stays installed after a refusal of %s',
    async (_case, status, reason, detail) => {
      api.exchangeStripeAppAuthorization.mockRejectedValue(
        refused(status, `ExchangeConnectorAuthorization.${reason}`, detail),
      );
      renderCallback(AUTHORIZED);

      expect(await screen.findByText(detail)).toBeInTheDocument();
      expect(
        screen.getByText(
          'Kaiten’s app stays installed in that Stripe account: you can uninstall it from Stripe.',
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Connect again' }),
      ).toBeNull();
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    },
  );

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
    expect(screen.queryByRole('button', { name: 'Connect again' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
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

// Stripe sends a code only once the app is installed in the account: a code it
// cannot be exchanged for leaves the app installed and connecting nothing, which
// a new authorization mends, since Stripe answers it with a new code.
describe('an app installed and not connected', () => {
  it('says so when Stripe sent a code with no state, sends nothing, and connects again', async () => {
    renderCallback({ outcome: 'installed' });

    expect(
      await screen.findByText(INSTALLED_NOT_CONNECTED),
    ).toBeInTheDocument();
    expect(api.exchangeStripeAppAuthorization).not.toHaveBeenCalled();
    await userEvent.click(await connectAgain());

    await waitFor(() =>
      expect(leaveForStripe).toHaveBeenCalledWith(AUTHORIZE_URL),
    );
    expect(api.createStripeAppAuthorization).toHaveBeenCalledWith(false);
  });

  it('connects a live account when one is asked for', async () => {
    renderCallback({ outcome: 'installed' });

    await userEvent.click(
      await screen.findByRole('button', { name: 'Live mode' }),
    );
    await userEvent.click(await connectAgain());

    await waitFor(() =>
      expect(api.createStripeAppAuthorization).toHaveBeenCalledWith(true),
    );
  });

  it.each([
    [
      'a state Kaiten does not know',
      422,
      'StateInvalid',
      'the authorization is unknown, used or expired: start the connection again',
    ],
    [
      'a code Stripe refused, expired after five minutes',
      422,
      'CodeRejected',
      'Stripe refused the authorization code: start the connection again',
    ],
    [
      'the connection not saved once the code was used',
      503,
      'StorageUnavailable',
      'the connection could not be saved: start it again in a moment',
    ],
    [
      'Stripe unreachable once it took the code',
      503,
      'CredentialsUnverified',
      'Stripe accepted the authorization and could not be reached to check the access it granted: connect Stripe again in a moment',
    ],
  ] as const)(
    'after %s: the API’s words, and connect again rather than retry',
    async (_case, status, reason, detail) => {
      api.exchangeStripeAppAuthorization.mockRejectedValue(
        refused(status, `ExchangeConnectorAuthorization.${reason}`, detail),
      );
      renderCallback(AUTHORIZED);

      expect(await screen.findByText(detail)).toBeInTheDocument();
      expect(screen.getByText(INSTALLED_NOT_CONNECTED)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
      await userEvent.click(await connectAgain());

      await waitFor(() =>
        expect(leaveForStripe).toHaveBeenCalledWith(AUTHORIZE_URL),
      );
      expect(api.exchangeStripeAppAuthorization).toHaveBeenCalledTimes(1);
    },
  );

  it('connects again when no answer of the API came back, as the code may be used', async () => {
    api.exchangeStripeAppAuthorization.mockRejectedValue(
      new ApiError({ data: 'Service Unavailable', status: 503 }),
    );
    renderCallback(AUTHORIZED);

    expect(await connectAgain()).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('connects again after a failure of Kaiten’s own, which spends the state once Stripe took the code', async () => {
    api.exchangeStripeAppAuthorization.mockRejectedValue(
      refused(500, 'INTERNAL', 'An unexpected error occurred'),
    );
    renderCallback(AUTHORIZED);

    expect(await connectAgain()).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('shows a refusal of the new authorization in the card', async () => {
    api.createStripeAppAuthorization.mockRejectedValue(
      refused(
        409,
        'CreateConnectorAuthorization.EntitlementLimitReached',
        'Active connector limit reached for this organization',
      ),
    );
    renderCallback({ outcome: 'installed' });

    await userEvent.click(await connectAgain());

    const card = screen.getByTestId('stripe-app-not-connected');
    expect(
      await within(card).findByText(
        'Active connector limit reached for this organization',
      ),
    ).toBeInTheDocument();
    expect(leaveForStripe).not.toHaveBeenCalled();
  });

  it('offers only the way back to a session that may not write the settings', async () => {
    getAuthToken.mockResolvedValue(sessionToken(['read:organizations']));
    renderWithClient(
      <>
        <StripeAppCallback
          onConnected={vi.fn()}
          returned={{ outcome: 'installed' }}
        />
        <ScopesRead />
      </>,
    );

    expect(
      await screen.findByText(INSTALLED_NOT_CONNECTED),
    ).toBeInTheDocument();
    await screen.findByText('scopes read');
    expect(
      screen.getByRole('link', { name: 'Back to the Stripe connector' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Connect again' })).toBeNull();
  });
});

// An organization Stripe already stands connected to through the app: a return
// that connects nothing leaves it so, which the page says, with the way to the
// connector rather than a new authorization of a working connection.
describe('an organization already connected through the app', () => {
  const INSTALLED_CONNECTED =
    'Kaiten’s app is installed in the Stripe account you chose, and this organization is already connected to Stripe through the app. The Stripe connector shows which account, and is where to connect another one.';
  const STILL_CONNECTED =
    'This organization stays connected to Stripe through Kaiten’s app, as it was. To connect another account or mode, start from the Stripe connector.';

  const toTheConnector = () =>
    screen.findByRole('link', { name: 'Open the Stripe connector' });

  it('says so when Stripe sent a code with no state, and links to the connector', async () => {
    standing('appConnected');
    renderCallback({ outcome: 'installed' });

    expect(await screen.findByText(INSTALLED_CONNECTED)).toBeInTheDocument();
    expect(screen.getByText('Stripe is connected')).toBeInTheDocument();
    expect(await toTheConnector()).toHaveAttribute(
      'href',
      '/integrations/connectors/stripe',
    );
    expect(screen.queryByText(INSTALLED_NOT_CONNECTED)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Connect again' })).toBeNull();
    expect(api.exchangeStripeAppAuthorization).not.toHaveBeenCalled();
    expect(api.createStripeAppAuthorization).not.toHaveBeenCalled();
  });

  it('says so after a state used or expired, as a callback address opened again, in the API’s words too', async () => {
    standing('appConnected');
    api.exchangeStripeAppAuthorization.mockRejectedValue(
      refused(
        422,
        'ExchangeConnectorAuthorization.StateInvalid',
        'the authorization is unknown, used or expired: start the connection again',
      ),
    );
    const onConnected = renderCallback(AUTHORIZED);

    expect(await screen.findByText(STILL_CONNECTED)).toBeInTheDocument();
    expect(
      screen.getByText(
        'the authorization is unknown, used or expired: start the connection again',
      ),
    ).toBeInTheDocument();
    expect(await toTheConnector()).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Connect again' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(onConnected).not.toHaveBeenCalled();
  });

  it.each([
    ['lost', 'appLost'],
    ['connected with a key', 'keyConnectedAppOffered'],
  ] as const)(
    'still offers to connect again when the connection is %s',
    async (_case, state) => {
      standing(state);
      renderCallback({ outcome: 'installed' });

      expect(
        await screen.findByText(INSTALLED_NOT_CONNECTED),
      ).toBeInTheDocument();
      expect(await connectAgain()).toBeEnabled();
      expect(screen.queryByText('Stripe is connected')).toBeNull();
    },
  );
});
