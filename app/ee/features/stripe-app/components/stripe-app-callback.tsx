import { Link } from '@tanstack/react-router';
import { PlugZap } from 'lucide-react';
import { type ReactNode, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { RoutePending } from '@/components/route';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  getProblem,
  ProblemAlert,
  STRIPE_CONNECTOR_ROUTE_ID,
  useBillingProvider,
} from '@/domains/billing';
import { useStripeAppExchange } from '../hooks/use-stripe-app-exchange';
import type { StripeAppReturn } from '../utils/stripe-app-return';

/**
 * The refusals that come once Stripe accepted the code: the app is installed in
 * that Stripe account by then, and Kaiten cannot uninstall it. They are Cloud
 * codes, which the tables generated from the Core API do not list.
 */
const REFUSED_AFTER_INSTALL: ReadonlySet<string> = new Set([
  'ExchangeConnectorAuthorization.AccountChanged',
  'ExchangeConnectorAuthorization.AccountInUse',
  'ExchangeConnectorAuthorization.CredentialsRejected',
]);

function isRefusedAfterInstall(error: unknown) {
  const code = getProblem(error)?.code;

  return code !== undefined && REFUSED_AFTER_INSTALL.has(code);
}

type NotConnectedProps = {
  children?: ReactNode;
  description?: string;
};

/** Stripe was not connected: why, and the way back to the connector, to start again. */
function NotConnected({ children, description }: NotConnectedProps) {
  const { t } = useTranslation();

  return (
    <div
      className="flex min-h-[400px] items-center justify-center p-4"
      data-testid="stripe-app-not-connected"
    >
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="flex items-center gap-2">
            <PlugZap className="size-5 text-muted-foreground" />
            <CardTitle>
              {t('Pages.Integrations.Connectors.Stripe.App.Callback.title')}
            </CardTitle>
          </div>
          {description ? (
            <CardDescription>{description}</CardDescription>
          ) : null}
        </CardHeader>
        {children ? (
          <CardContent className="space-y-3">{children}</CardContent>
        ) : null}
        <CardFooter>
          <Button
            nativeButton={false}
            render={
              <Link
                params={{ connectorId: STRIPE_CONNECTOR_ROUTE_ID }}
                replace
                to="/integrations/connectors/$connectorId"
              >
                {t('Pages.Integrations.Connectors.Stripe.App.Callback.back')}
              </Link>
            }
            role="link"
          />
        </CardFooter>
      </Card>
    </div>
  );
}

type StripeAppCallbackProps = {
  /** Opens the page of the Stripe connector, once Stripe is connected. */
  onConnected: () => void;
  /** What Stripe's redirect brought back. */
  returned: StripeAppReturn;
};

/** The exchange, once where Stripe stood before it is known. */
function Exchange({ onConnected, returned }: StripeAppCallbackProps) {
  const { t } = useTranslation();
  const { provider } = useBillingProvider('STRIPE');
  // Read before the exchange refreshes it: a key the app replaces is the person's to delete.
  const [replacesKey] = useState(
    () => Boolean(provider?.connected) && provider?.connectionKind !== 'OAUTH',
  );
  const connected = useCallback(() => {
    const message = t('Pages.Integrations.Connectors.Stripe.Toast.connected');
    if (replacesKey) {
      toast.success(message, {
        description: t(
          'Pages.Integrations.Connectors.Stripe.App.Toast.deleteKey',
        ),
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

  if (returned.outcome === 'declined') {
    return (
      <NotConnected
        description={t(
          'Pages.Integrations.Connectors.Stripe.App.Callback.declined',
        )}
      />
    );
  }
  if (exchange.failure) {
    return (
      <NotConnected>
        <ProblemAlert error={exchange.failure} onRetry={exchange.retry} />
        {isRefusedAfterInstall(exchange.failure) ? (
          <p className="text-sm text-muted-foreground">
            {t(
              'Pages.Integrations.Connectors.Stripe.App.Callback.appInstalled',
            )}
          </p>
        ) : null}
      </NotConnected>
    );
  }

  return (
    <RoutePending
      message={t(
        'Pages.Integrations.Connectors.Stripe.App.Callback.connecting',
      )}
    />
  );
}

/**
 * Where Stripe sends the person back after they chose an account and allowed
 * Kaiten's app, or declined to. An authorization is exchanged as the page opens,
 * once; connected, the page gives way to the connector's, with a toast that also
 * asks to delete the key the app replaced, which Kaiten cannot. A refusal stays on
 * this page in the API's words: a Stripe that could not be reached can be asked
 * again with the same code, anything else starts again from the connector's page.
 * Refused once the app was installed, the page says it stays installed.
 *
 * The exchange waits for where Stripe stood, which says whether a key is replaced.
 */
export function StripeAppCallback(props: StripeAppCallbackProps) {
  const { t } = useTranslation();
  const { isPending } = useBillingProvider('STRIPE');

  return isPending ? (
    <RoutePending
      message={t(
        'Pages.Integrations.Connectors.Stripe.App.Callback.connecting',
      )}
    />
  ) : (
    <Exchange {...props} />
  );
}
