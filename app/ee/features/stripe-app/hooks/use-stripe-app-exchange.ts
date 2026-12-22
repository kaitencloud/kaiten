import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { invalidateBillingProviderQueries } from '@/domains/billing';
import { exchangeStripeAppAuthorization } from '../stripe-app.api';

type Authorization = { code: string; state: string };

/**
 * Completes a connection with what Stripe's redirect carried, once. A state is good
 * for a single exchange, so the request is sent when the page opens and never again
 * on its own: not when React runs the effect twice, not when the page renders again.
 * `retry` sends the same code and state: the caller offers it only for the one failure
 * that leaves both usable, Stripe unreachable before it took the code
 * (`ProviderUnavailable`). After any other, a new authorization is what can connect.
 *
 * Once connected, what reads the connection is refreshed before `onConnected` runs,
 * so that the page it leads to opens on the new connection.
 */
export function useStripeAppExchange(
  authorization: Authorization | undefined,
  onConnected: () => void,
) {
  const queryClient = useQueryClient();
  const { error, mutate } = useMutation({
    mutationFn: ({ code, state }: Authorization) =>
      exchangeStripeAppAuthorization(code, state),
    onSuccess: () => invalidateBillingProviderQueries(queryClient),
  });
  const sent = useRef(false);
  const code = authorization?.code;
  const state = authorization?.state;

  const send = useCallback(() => {
    if (code && state) {
      mutate({ code, state }, { onSuccess: onConnected });
    }
  }, [code, mutate, onConnected, state]);

  useEffect(() => {
    if (!sent.current && code && state) {
      sent.current = true;
      send();
    }
  }, [code, send, state]);

  return { failure: error, retry: send };
}
