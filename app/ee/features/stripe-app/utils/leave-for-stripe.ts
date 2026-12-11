/**
 * Sends the whole page to Stripe, where the person authorizes Kaiten's app; Stripe
 * sends them back to the callback route. A module of its own, so that a test can
 * stand in for the browser leaving.
 */
export const leaveForStripe = (url: string) => {
  window.location.assign(url);
};
