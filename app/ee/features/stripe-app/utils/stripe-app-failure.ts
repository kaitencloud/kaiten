import { getProblemCode, handleBillingProblem } from '@/domains/billing';

// The exchange's codes are Cloud codes, which the tables generated from the Core API
// do not list (app/ee/README.md lists them).
const EXCHANGE = 'ExchangeConnectorAuthorization';

/**
 * The refusals of an exchange that leave the app installed in the Stripe account.
 * Stripe redirects with a code only once the app is installed there, so it is
 * installed whoever refuses the code: Kaiten, for a state it did not issue or no
 * longer holds (`StateInvalid`, decided before Stripe is called); Stripe, for a code
 * that expired (it lives five minutes) or was used (`CodeRejected`); or a check once
 * Stripe accepted it. Kaiten cannot uninstall the app.
 */
const REFUSED_AFTER_INSTALL: ReadonlySet<string> = new Set([
  `${EXCHANGE}.AccountChanged`,
  `${EXCHANGE}.AccountInUse`,
  `${EXCHANGE}.CredentialsRejected`,
  `${EXCHANGE}.StateInvalid`,
  `${EXCHANGE}.CodeRejected`,
  `${EXCHANGE}.StorageUnavailable`,
  `${EXCHANGE}.CredentialsUnverified`,
]);

/**
 * The failures a new authorization mends, and only a new one: the state or the code
 * is spent or unknown, or the exchange stopped once Stripe had accepted the code
 * (what it wrote is put back). Stripe answers a new authorization of an account where
 * the app is installed with a new code. The licence check that could not answer is
 * answered both before and after the code is used, so a new authorization is what is
 * safe for it too.
 */
const CONNECT_AGAIN: ReadonlySet<string> = new Set([
  `${EXCHANGE}.StateInvalid`,
  `${EXCHANGE}.CodeRejected`,
  `${EXCHANGE}.StorageUnavailable`,
  `${EXCHANGE}.CredentialsUnverified`,
  `${EXCHANGE}.EntitlementVerificationUnavailable`,
  `${EXCHANGE}.ActivationFailed`,
  'Entitlement.VerificationUnavailable',
]);

/** The one failure the same code and state can be sent again for: Stripe could not be reached to exchange it. */
const RETRY_SAME_CODE: ReadonlySet<string> = new Set([
  `${EXCHANGE}.ProviderUnavailable`,
]);

/**
 * What the callback offers after a failed exchange:
 * - `retry`: send the same code again, which can work;
 * - `connectAgain`: start a new authorization, for a failure only a new code mends, or
 *   one whose answer never came (a gateway's 5xx, the network), when the code may have
 *   been used;
 * - `uninstall`: nothing Kaiten can do, and the app stays installed in that account;
 * - `none`: nothing to offer but the way back.
 */
export type StripeAppRemedy = 'connectAgain' | 'none' | 'retry' | 'uninstall';

export function stripeAppRemedy(error: unknown): StripeAppRemedy {
  const code = getProblemCode(error);
  if (code === undefined) {
    const { status } = handleBillingProblem(error);

    return status === undefined || status >= 500 ? 'connectAgain' : 'none';
  }
  if (RETRY_SAME_CODE.has(code)) {
    return 'retry';
  }
  if (CONNECT_AGAIN.has(code)) {
    return 'connectAgain';
  }

  return REFUSED_AFTER_INSTALL.has(code) ? 'uninstall' : 'none';
}
