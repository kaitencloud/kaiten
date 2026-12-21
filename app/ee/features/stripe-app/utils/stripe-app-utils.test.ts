import { describe, expect, it } from 'vite-plus/test';
import { stripeProvider } from '../../../../e2e/app/_support/model/billing-capabilities';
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

  it('is a decline without both, and when Stripe sent an error instead', () => {
    expect(
      readStripeAppReturn(validateStripeAppCallbackSearch({ state: 'st_1' })),
    ).toEqual({ outcome: 'declined' });
    expect(
      readStripeAppReturn(
        validateStripeAppCallbackSearch({
          error: 'access_denied',
          error_description: 'The user denied your request',
        }),
      ),
    ).toEqual({ outcome: 'declined' });
  });

  it('keeps nothing the API would refuse: no other type, nothing empty, nothing too long', () => {
    expect(
      validateStripeAppCallbackSearch({
        code: 42,
        state: 'a'.repeat(513),
      }),
    ).toEqual({ code: undefined, state: undefined });
    expect(validateStripeAppCallbackSearch({ code: '', state: 's' })).toEqual({
      code: undefined,
      state: 's',
    });
  });
});
