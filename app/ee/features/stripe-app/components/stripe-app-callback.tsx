import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { RoutePending } from '@/components/route';
import { ProblemAlert, useBillingProvider } from '@/domains/billing';
import { useStripeAppExchange } from '../hooks/use-stripe-app-exchange';
import { stripeAppRemedy } from '../utils/stripe-app-failure';
import type { StripeAppReturn } from '../utils/stripe-app-return';
import { StripeAppConnectAgain } from './stripe-app-connect-again';
import { StripeAppConnected } from './stripe-app-connected';
import { StripeAppNotConnected } from './stripe-app-not-connected';

type StripeAppCallbackProps = {
  /** Opens the page of the Stripe connector, once Stripe is connected. */
  onConnected: () => void;
  /** What Stripe's redirect brought back. */
  returned: StripeAppReturn;
};

/** A failed exchange: the API's words, and what can be done about it. */
function ExchangeFailed({
  connectedThroughApp,
  failure,
  retry,
}: {
  connectedThroughApp: boolean;
  failure: unknown;
  retry: () => void;
}) {
  const { t } = useTranslation();
  const remedy = stripeAppRemedy(failure);
  // Retry is offered only where the same code can still work.
  const alert = (
    <ProblemAlert
      error={failure}
      onRetry={remedy === 'retry' ? retry : undefined}
    />
  );

  if (remedy === 'connectAgain' && connectedThroughApp) {
    return (
      <StripeAppConnected
        description={t('Cloud.StripeApp.Callback.stillConnected')}
      >
        {alert}
      </StripeAppConnected>
    );
  }
  if (remedy === 'connectAgain') {
    return (
      <StripeAppConnectAgain
        description={t('Cloud.StripeApp.Callback.installedNotConnected')}
      >
        {alert}
      </StripeAppConnectAgain>
    );
  }

  return (
    <StripeAppNotConnected>
      {alert}
      {remedy === 'uninstall' ? (
        <p className="text-sm text-muted-foreground">
          {t('Cloud.StripeApp.Callback.appInstalled')}
        </p>
      ) : null}
    </StripeAppNotConnected>
  );
}

/** The exchange, once where Stripe stood before it is known. */
function Exchange({ onConnected, returned }: StripeAppCallbackProps) {
  const { t } = useTranslation();
  const { provider, standing } = useBillingProvider('STRIPE');
  // Read before the exchange refreshes it: a key the app replaces is the person's to delete.
  const [replacesKey] = useState(
    () => Boolean(provider?.connected) && provider?.connectionKind !== 'OAUTH',
  );
  // Stripe already connected to this organization through the app, the connector's
  // own reading of it: a return that connects nothing leaves it so, and is no reason
  // to authorize again. A lost connection, or a key, is not this.
  const connectedThroughApp =
    standing.state === 'connected' && provider?.connectionKind === 'OAUTH';
  const connected = useCallback(() => {
    const message = t('Pages.Integrations.Connectors.Stripe.Toast.connected');
    if (replacesKey) {
      toast.success(message, {
        description: t('Cloud.StripeApp.Toast.deleteKey'),
      });
    } else {
      toast.success(message);
    }
    onConnected();
  }, [onConnected, replacesKey, t]);
  const exchange = useStripeAppExchange(
    returned.outcome === 'authorized' ? returned : undefined,
    connected,
  );

  switch (returned.outcome) {
    case 'declined':
      return (
        <StripeAppNotConnected
          description={t('Cloud.StripeApp.Callback.declined')}
        />
      );
    case 'installed':
      return connectedThroughApp ? (
        <StripeAppConnected
          description={t('Cloud.StripeApp.Callback.installedConnected')}
        />
      ) : (
        <StripeAppConnectAgain
          description={t('Cloud.StripeApp.Callback.installedNotConnected')}
        />
      );
    case 'nothing':
      return (
        <StripeAppNotConnected
          description={t('Cloud.StripeApp.Callback.nothing')}
        />
      );
    case 'authorized':
      break;
  }
  if (exchange.failure) {
    return (
      <ExchangeFailed
        connectedThroughApp={connectedThroughApp}
        failure={exchange.failure}
        retry={exchange.retry}
      />
    );
  }

  return <RoutePending message={t('Cloud.StripeApp.Callback.connecting')} />;
}

/**
 * Where Stripe sends the person back once they chose an account for Kaiten's app.
 * Stripe sends a code only once the app is installed in that account:
 * - with Kaiten's state, the two are exchanged as the page opens, once; connected,
 *   the page gives way to the connector's, with a toast that also asks to delete the
 *   key the app replaced, which Kaiten cannot;
 * - with no state (an install started from the Stripe App Marketplace, or a tab whose
 *   state is gone), nothing is sent: the app is installed and connects nothing, and
 *   the page offers to connect again, which Stripe answers with a new code. Where
 *   Stripe already stands connected through the app, the page says so and links to
 *   the connector instead: a new authorization would only re-authorize it;
 * - without a code, `access_denied` is the person declining, and anything else says
 *   only that nothing came back.
 *
 * A refused exchange stays on this page in the API's words. A Stripe that could not
 * be reached before it took the code can be asked again with the same code; a code or
 * a state that is spent or unknown, or an exchange stopped once Stripe took the code,
 * is mended by connecting again, unless Stripe stands connected through the app, which
 * the page then says, with the link to the connector; a refusal once Stripe issued the
 * code (an account, a credential, the licence or the mode refused) leaves the app
 * installed, which the page says, since Kaiten cannot uninstall it.
 *
 * The exchange waits for where Stripe stood, which says whether a key is replaced.
 */
export function StripeAppCallback(props: StripeAppCallbackProps) {
  const { t } = useTranslation();
  const { isPending } = useBillingProvider('STRIPE');

  return isPending ? (
    <RoutePending message={t('Cloud.StripeApp.Callback.connecting')} />
  ) : (
    <Exchange {...props} />
  );
}
