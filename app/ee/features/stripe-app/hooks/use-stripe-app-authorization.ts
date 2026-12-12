import { useMutation } from '@tanstack/react-query';
import { getSafeProviderUrl } from '@/domains/billing';
import { createStripeAppAuthorization } from '../stripe-app.api';
import { leaveForStripe } from '../utils/leave-for-stripe';

/**
 * Starts a connection through Kaiten's Stripe App: asks the API for Stripe's link,
 * then leaves for it, and Stripe sends the person back to the callback route. The
 * action reads as under way until the browser has left. A refusal (the plan, a
 * Vault, a mode this deployment does not offer) is the caller's to show, where the
 * person is looking.
 *
 * The link is followed only when it is an https address: it comes from the API,
 * and a link is not the console's to trust blindly.
 *
 * `onError` hears a refusal as it happens, for a caller that tells it in a toast
 * rather than from `failure`.
 */
export function useStripeAppAuthorization({
  onError,
}: { onError?: (error: unknown) => void } = {}) {
  const mutation = useMutation({
    mutationFn: async (livemode: boolean) => {
      const { authorizeUrl } = await createStripeAppAuthorization(livemode);
      const url = getSafeProviderUrl(authorizeUrl);
      if (!url) {
        throw new Error('The link to Stripe is not an https address.');
      }

      return url;
    },
    onError,
    onSuccess: (url) => leaveForStripe(url),
  });

  return {
    failure: mutation.error,
    isStarting: mutation.isPending || mutation.isSuccess,
    reset: mutation.reset,
    start: (livemode: boolean) => mutation.mutate(livemode),
  };
}
