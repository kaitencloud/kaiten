import { describe, expect, it } from 'vite-plus/test';
import { ApiError } from '@/lib/errors';
import { stripeProvider } from '../../../../e2e/app/_support/model/billing-capabilities';
import { stripeAppRemedy } from './stripe-app-failure';
import { appOffer, initialMode, offeredModes } from './stripe-app-modes';
import {
  readStripeAppReturn,
  validateStripeAppCallbackSearch,
} from './stripe-app-return';

describe('the modes the Stripe App is offered in', () => {
  it('are those the deployment lists, test first', () => {
    expect(offeredModes(stripeProvider('appOffered'))).toEqual(['test', 'live']);
    expect(
      offeredModes({
        ...stripeProvider('appOffered'),
        oauth: { live: true, test: false },
      }),
    ).toEqual(['live']);
  });

  it('are none where the deployment offers no app, as on Community and self-hosted', () => {
    expect(offeredModes(stripeProvider('available'))).toEqual([]);
    expect(offeredModes(undefined)).toEqual([]);
  });

  it('start on the mode asked for when it is offered, else on a test account', () => {
    expect(initialMode(['test', 'live'], true)).toBe('live');
    expect(initialMode(['test', 'live'], undefined)).toBe('test');
    expect(initialMode(['live'], false)).toBe('live');
    expect(initialMode([], false)).toBeUndefined();
  });
});

describe('what the Stripe App offers', () => {
  it('is to connect Stripe where it can be, and to replace the key that connects it', () => {
    expect(
      appOffer({ state: 'available' }, stripeProvider('appOffered')),
    ).toBe('connect');
    expect(
      appOffer(
        { livemode: false, state: 'connected' },
        stripeProvider('keyConnectedAppOffered'),
      ),
    ).toBe('replaceKey');
  });

  it('is nothing once the app connects it, while it is lost, or where it cannot be connected', () => {
    expect(
      appOffer(
        { livemode: false, state: 'connected' },
        stripeProvider('appConnected'),
      ),
    ).toBeUndefined();
    expect(appOffer({ state: 'lost' }, stripeProvider('appLost'))).toBe(
      undefined,
    );
    expect(
      appOffer(
        { reason: 'NOT_ENTITLED', state: 'unavailable' },
        stripeProvider('notEntitled'),
      ),
    ).toBeUndefined();
    expect(appOffer(undefined, undefined)).toBeUndefined();
  });
});

describe("what Stripe's redirect brought back", () => {
  it('is an authorization to exchange when it carries a code and a state', () => {
    expect(
      readStripeAppReturn(
        validateStripeAppCallbackSearch({ code: 'ac_1', state: 'st_1' }),
      ),
    ).toEqual({ code: 'ac_1', outcome: 'authorized', state: 'st_1' });
  });

  it('is an app installed and not connected when it carries a code alone: Stripe sends one only once the app is installed', () => {
    expect(
      readStripeAppReturn(validateStripeAppCallbackSearch({ code: 'ac_1' })),
    ).toEqual({ outcome: 'installed' });
  });

  it('is a decline when Stripe says the access was denied, with a state or without', () => {
    expect(
      readStripeAppReturn(
        validateStripeAppCallbackSearch({
          error: 'access_denied',
          error_description: 'The user denied your request',
          state: 'st_1',
        }),
      ),
    ).toEqual({ outcome: 'declined' });
    expect(
      readStripeAppReturn(
        validateStripeAppCallbackSearch({ error: 'access_denied' }),
      ),
    ).toEqual({ outcome: 'declined' });
  });

  it('is nothing with neither a code nor a decline', () => {
    expect(
      readStripeAppReturn(validateStripeAppCallbackSearch({ state: 'st_1' })),
    ).toEqual({ outcome: 'nothing' });
    expect(readStripeAppReturn(validateStripeAppCallbackSearch({}))).toEqual({
      outcome: 'nothing',
    });
    expect(
      readStripeAppReturn(
        validateStripeAppCallbackSearch({
          error: 'invalid_request',
          state: 'st_1',
        }),
      ),
    ).toEqual({ outcome: 'nothing' });
  });

  it('keeps nothing the API would refuse: no other type, nothing empty, nothing too long', () => {
    const kept = validateStripeAppCallbackSearch({
      code: 42,
      error: 'e'.repeat(513),
      state: 'a'.repeat(513),
    });
    expect(Object.keys(kept).sort()).toEqual(['code', 'error', 'state']);
    expect(Object.values(kept)).toEqual([undefined, undefined, undefined]);
    expect(
      validateStripeAppCallbackSearch({
        code: '',
        error: 'access_denied',
        error_description: 'never read',
        state: 's',
      }),
    ).toStrictEqual({ code: undefined, error: 'access_denied', state: 's' });
  });
});

describe('what a failed exchange offers', () => {
  const failed = (status: number, code?: string) =>
    new ApiError({
      data: code ? { code, detail: 'refused', status } : 'Bad gateway',
      status,
    });

  it.each([
    ['Stripe unreachable before it took the code', 503, 'ProviderUnavailable', 'retry'],
    ['a state unknown, used or expired', 422, 'StateInvalid', 'connectAgain'],
    ['a code Stripe refused, expired or used', 422, 'CodeRejected', 'connectAgain'],
    ['the connection not saved, once the code was used', 503, 'StorageUnavailable', 'connectAgain'],
    ['the credential not checked, once the code was used', 503, 'CredentialsUnverified', 'connectAgain'],
    ['the licence unread', 503, 'EntitlementVerificationUnavailable', 'connectAgain'],
    ['the activation failing', 500, 'ActivationFailed', 'connectAgain'],
    ['the account in use', 409, 'AccountInUse', 'uninstall'],
    ['another account than the customers’', 409, 'AccountChanged', 'uninstall'],
    ['the credential refused', 422, 'CredentialsRejected', 'uninstall'],
    ['the licence, checked again as the exchange starts', 403, 'NotEntitled', 'uninstall'],
    ['the active-connector limit, checked again', 409, 'EntitlementLimitReached', 'uninstall'],
    ['the mode no longer offered', 422, 'OAuthNotOffered', 'uninstall'],
    ['an invalid connector name', 400, 'InvalidConnectorName', 'none'],
  ] as const)('%s: %s', (_case, status, reason, remedy) => {
    expect(
      stripeAppRemedy(failed(status, `ExchangeConnectorAuthorization.${reason}`)),
    ).toBe(remedy);
  });

  it('connects again when the limit could not be read, before or after the code', () => {
    expect(
      stripeAppRemedy(failed(503, 'Entitlement.VerificationUnavailable')),
    ).toBe('connectAgain');
  });

  it('connects again when no answer of the API came back: the code may be used', () => {
    expect(stripeAppRemedy(failed(503))).toBe('connectAgain');
    expect(stripeAppRemedy(failed(502))).toBe('connectAgain');
    expect(stripeAppRemedy(new TypeError('Failed to fetch'))).toBe(
      'connectAgain',
    );
    expect(stripeAppRemedy(failed(400))).toBe('none');
  });

  it('connects again after a failure of Kaiten’s own, which spends the state once Stripe took the code', () => {
    expect(stripeAppRemedy(failed(500, 'INTERNAL'))).toBe('connectAgain');
    expect(stripeAppRemedy(failed(503, 'Some.Unavailable'))).toBe(
      'connectAgain',
    );
    // A refusal names its own remedy, or none.
    expect(stripeAppRemedy(failed(422, 'Some.Refusal'))).toBe('none');
  });
});
