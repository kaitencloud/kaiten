/** The longest code or state the API takes: Stripe's codes and Kaiten's states are a few dozen characters. */
const MAX_FIELD = 512;

/**
 * What Stripe's redirect brought back. Stripe sends a `code` only once the app is
 * installed in the account the person chose, so a code always means installed:
 * - `authorized`: a code and Kaiten's state, which this console issued; the two are
 *   exchanged;
 * - `installed`: a code with no state. The install did not start here (from the
 *   Stripe App Marketplace, or a tab whose state is gone): the app is installed in
 *   that account and connects nothing. The code is not sent, since the state is what
 *   binds it to this person and this organization: anyone else's code would connect
 *   anyone else's account;
 * - `declined`: Stripe said `error=access_denied`, the person left without allowing
 *   Kaiten's access;
 * - `nothing`: neither, another `error` or a bare visit.
 *
 * Nothing else of the address is read: what Stripe says of a refusal
 * (`error_description`) is not the console's to repeat.
 */
export type StripeAppReturn =
  | { code: string; outcome: 'authorized'; state: string }
  | { outcome: 'declined' }
  | { outcome: 'installed' }
  | { outcome: 'nothing' };

/** The search of the callback route, as the router validates it. */
export type StripeAppCallbackSearch = {
  code?: string;
  /** Only compared with `access_denied`, never shown. */
  error?: string;
  state?: string;
};

const field = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' && value.length <= MAX_FIELD
    ? value
    : undefined;

/** Keeps the code, the error and the state of the address, when they are fit to read. */
export function validateStripeAppCallbackSearch(
  search: Record<string, unknown>,
): StripeAppCallbackSearch {
  return {
    code: field(search.code),
    error: field(search.error),
    state: field(search.state),
  };
}

/** What came back, from the validated search. */
export function readStripeAppReturn(
  search: StripeAppCallbackSearch,
): StripeAppReturn {
  if (search.code && search.state) {
    return { code: search.code, outcome: 'authorized', state: search.state };
  }
  if (search.code) {
    return { outcome: 'installed' };
  }

  return search.error === 'access_denied'
    ? { outcome: 'declined' }
    : { outcome: 'nothing' };
}
