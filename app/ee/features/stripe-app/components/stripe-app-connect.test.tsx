import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { handleGetBillingCapabilities } from '@/api-client/msw.gen';
import { useActionAccess, useBillingProvider } from '@/domains/billing';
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
import { StripeAppConnect } from './stripe-app-connect';
import { StripeAppReconnect } from './stripe-app-reconnect';

const getAuthToken = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const api = vi.hoisted(() => ({
  createStripeAppAuthorization: vi.fn(),
  exchangeStripeAppAuthorization: vi.fn(),
}));
const leaveForStripe = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));
vi.mock('sonner', () => ({ toast }));
// The operations are Cloud routes: their problem codes are not in the tables
// the mock server checks refusals against, so the calls are stood in for here.
vi.mock('../stripe-app.api', () => api);
vi.mock('../utils/leave-for-stripe', () => ({ leaveForStripe }));

useBillingTexts();

const AUTHORIZE_URL =
  'https://marketplace.stripe.com/oauth/v2/authorize?client_id=ca_1&state=st_1';

beforeEach(() => {
  getAuthToken.mockResolvedValue(
    sessionToken(['read:organizations', 'write:organizations']),
  );
  api.createStripeAppAuthorization.mockReset();
  api.createStripeAppAuthorization.mockResolvedValue({
    authorizeUrl: AUTHORIZE_URL,
    expiresAt: '2026-12-11T10:10:00Z',
  });
  leaveForStripe.mockReset();
  toast.error.mockReset();
});

function standing(state: StripeStanding) {
  server.use(
    handleGetBillingCapabilities({
      body: billingCapabilitiesProfiles.stackWithStripe(state),
    }),
  );
}

/**
 * Says when what the components read is in: where Stripe stands and what the
 * session may do. A component that renders nothing is judged after it.
 */
function Settled() {
  const { isPending } = useBillingProvider('STRIPE');
  const { isPending: readingScopes } = useActionAccess(
    'connector.settings.update',
  );

  return isPending || readingScopes ? null : <p>settled</p>;
}

/** A refusal of the API, as the shared client throws it. */
const refused = (status: number, code: string, detail: string) =>
  new ApiError({ data: { code, detail, status }, status });

describe('connecting through the Stripe App', () => {
  it('is offered, recommended, where Stripe can be connected, and starts on a test account', async () => {
    standing('appOffered');
    renderWithClient(<StripeAppConnect />);

    expect(
      await screen.findByRole('heading', { name: 'Connect with the Stripe App' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Recommended')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Test mode' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Connect with Stripe' }),
    );

    await waitFor(() =>
      expect(leaveForStripe).toHaveBeenCalledWith(AUTHORIZE_URL),
    );
    expect(api.createStripeAppAuthorization).toHaveBeenCalledWith(false);
  });

  it('connects a live account when one is asked for', async () => {
    standing('appOffered');
    renderWithClient(<StripeAppConnect />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Live mode' }),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Connect with Stripe' }),
    );

    await waitFor(() =>
      expect(api.createStripeAppAuthorization).toHaveBeenCalledWith(true),
    );
  });

  it('offers to replace a key with the app, starting on the mode of that key', async () => {
    standing('keyConnectedAppOffered');
    renderWithClient(<StripeAppConnect />);

    expect(
      await screen.findByRole('heading', {
        name: 'Use the Stripe App instead of the key',
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Recommended')).toBeNull();
    expect(screen.getByRole('button', { name: 'Test mode' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it.each([
    ['the app connects Stripe already', 'appConnected'],
    ['the connection is lost, which its notice deals with', 'appLost'],
    ['the deployment offers no app', 'available'],
    ['Stripe cannot be connected here', 'notEntitled'],
  ] as const)('is not offered where %s', async (_case, state) => {
    standing(state);
    renderWithClient(
      <>
        <StripeAppConnect />
        <Settled />
      </>,
    );

    await screen.findByText('settled');
    expect(screen.queryByTestId('stripe-app-connect')).toBeNull();
  });

  it('is not offered to a session that may not write the settings', async () => {
    getAuthToken.mockResolvedValue(sessionToken(['read:organizations']));
    standing('appOffered');
    renderWithClient(
      <>
        <StripeAppConnect />
        <Settled />
      </>,
    );

    await screen.findByText('settled');
    expect(screen.queryByTestId('stripe-app-connect')).toBeNull();
  });

  it('shows a refusal in the API’s words, and stays', async () => {
    standing('appOffered');
    api.createStripeAppAuthorization.mockRejectedValue(
      refused(
        403,
        'CreateConnectorAuthorization.NotEntitled',
        'the connector is not included in the license of this organization',
      ),
    );
    renderWithClient(<StripeAppConnect />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect with Stripe' }),
    );

    expect(
      await screen.findByText(
        'the connector is not included in the license of this organization',
      ),
    ).toBeInTheDocument();
    expect(leaveForStripe).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: 'Connect with Stripe' }),
    ).toBeEnabled();
  });

  it('does not follow a link that is not an https address', async () => {
    standing('appOffered');
    api.createStripeAppAuthorization.mockResolvedValue({
      authorizeUrl: 'javascript:alert(1)',
      expiresAt: '2026-12-11T10:10:00Z',
    });
    renderWithClient(<StripeAppConnect />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect with Stripe' }),
    );

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(leaveForStripe).not.toHaveBeenCalled();
  });
});

describe('reconnecting a lost connection', () => {
  it('starts in the mode the lost connection reached', async () => {
    standing('appLost');
    renderWithClient(<StripeAppReconnect livemode />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Reconnect with Stripe' }),
    );

    await waitFor(() =>
      expect(leaveForStripe).toHaveBeenCalledWith(AUTHORIZE_URL),
    );
    expect(api.createStripeAppAuthorization).toHaveBeenCalledWith(true);
  });

  it('tells a refusal in a toast, since it sits in a notice', async () => {
    standing('appLost');
    api.createStripeAppAuthorization.mockRejectedValue(
      refused(
        422,
        'CreateConnectorAuthorization.OAuthNotOffered',
        'this deployment does not offer to connect this connector through OAuth in that mode',
      ),
    );
    renderWithClient(<StripeAppReconnect livemode={false} />);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Reconnect with Stripe' }),
    );

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'this deployment does not offer to connect this connector through OAuth in that mode',
      ),
    );
    expect(leaveForStripe).not.toHaveBeenCalled();
  });

  it('is not offered to a session that may not write the settings', async () => {
    getAuthToken.mockResolvedValue(sessionToken(['read:organizations']));
    standing('appLost');
    renderWithClient(
      <>
        <StripeAppReconnect livemode={false} />
        <Settled />
      </>,
    );

    await screen.findByText('settled');
    expect(
      screen.queryByRole('button', { name: 'Reconnect with Stripe' }),
    ).toBeNull();
  });
});
