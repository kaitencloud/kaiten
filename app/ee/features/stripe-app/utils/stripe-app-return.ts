/** The longest code or state the API takes: Stripe's codes and Kaiten's states are a few dozen characters. */
const MAX_FIELD = 512;

/**
 * What Stripe's redirect brought back: the code and the state to exchange when the
 * person authorized Kaiten's app, or nothing to exchange when they did not (they
 * left Stripe, or Stripe sent an `error` instead). Nothing else of the address is
 * read: what Stripe says of a refusal is not the console's to repeat.
 */
export type StripeAppReturn =
  | { code: string; outcome: 'authorized'; state: string }
  | { outcome: 'declined' };

/** The search of the callback route, as the router validates it. */
export type StripeAppCallbackSearch = {
  code?: string;
  state?: string;
};

const field = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' && value.length <= MAX_FIELD
    ? value
    : undefined;

/** Keeps the code and the state of the address, when they are fit to send. */
export function validateStripeAppCallbackSearch(
  search: Record<string, unknown>,
): StripeAppCallbackSearch {
  return { code: field(search.code), state: field(search.state) };
}

/** What came back, from the validated search: an exchange needs both halves. */
export function readStripeAppReturn(
  search: StripeAppCallbackSearch,
): StripeAppReturn {
  return search.code && search.state
    ? { code: search.code, outcome: 'authorized', state: search.state }
    : { outcome: 'declined' };
}
