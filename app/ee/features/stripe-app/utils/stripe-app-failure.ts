import { getProblemCode, handleBillingProblem } from '@/domains/billing';

// The exchange's codes are Cloud codes, which the tables generated from the Core API
// do not list (app/ee/README.md lists them).
const EXCHANGE = 'ExchangeConnectorAuthorization';

/**
 * The refusals of an exchange that leave the app installed in the Stripe account.
 * Stripe redirects with a code only once the app is installed there, so it is
 * installed whoever refuses the code: Kaiten, for a state it did not issue or no
 * longer holds (`StateInvalid`, decided before Stripe is called), or for what it
 * checks again as the exchange starts (the licence, the active-connector limit, the
 * mode offered); Stripe, for a code that expired (it lives five minutes) or was used
 * (`CodeRejected`); or a check once Stripe accepted it. Kaiten cannot uninstall the
 * app.
 */
const REFUSED_AFTER_INSTALL: ReadonlySet<string> = new Set([
  `${EXCHANGE}.AccountChanged`,
  `${EXCHANGE}.AccountInUse`,
  `${EXCHANGE}.CredentialsRejected`,
  `${EXCHANGE}.EntitlementLimitReached`,
  `${EXCHANGE}.NotEntitled`,
  `${EXCHANGE}.OAuthNotOffered`,
  `${EXCHANGE}.StateInvalid`,
  `${EXCHANGE}.CodeRejected`,
  `${EXCHANGE}.StorageUnavailable`,
  `${EXCHANGE}.CredentialsUnverified`,
]);

/**
 * The failures a new authorization mends, and only a new one: the state or the code
 * is spent or unknown, or the exchange stopped once Stripe had accepted the code
 * (what it wrote is put back). Stripe answers a new authorization of an account where
 * the app is installed with a new code. The licence check that could not answer, and
 * `StorageUnavailable` (the refresh lock or what the exchange replaces not had before
 * the code is sent, a write after), are answered both before and after the code is
 * used, so a new authorization is what is safe for them too.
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
 *   one the API names no remedy for: a server failure (Kaiten's own 500, which once
 *   Stripe accepted the code spends the state all the same, or a gateway's 5xx) or an
 *   answer that never came (the network), when the code may have been used. A new
 *   authorization is always safe: Stripe answers it with a new code;
 * - `uninstall`: nothing Kaiten can do, and the app stays installed in that account;
 * - `none`: nothing to offer but the way back.
 */
export type StripeAppRemedy = 'connectAgain' | 'none' | 'retry' | 'uninstall';

export function stripeAppRemedy(error: unknown): StripeAppRemedy {
  const code = getProblemCode(error);
  if (code !== undefined && RETRY_SAME_CODE.has(code)) {
    return 'retry';
  }
  if (code !== undefined && CONNECT_AGAIN.has(code)) {
    return 'connectAgain';
  }
  if (code !== undefined && REFUSED_AFTER_INSTALL.has(code)) {
    return 'uninstall';
  }
  const { status } = handleBillingProblem(error);

  return status === undefined || status >= 500 ? 'connectAgain' : 'none';
}
