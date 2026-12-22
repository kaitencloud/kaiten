import { CircleCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StripeAppCallbackCard } from './stripe-app-callback-card';

type StripeAppConnectedProps = {
  children?: ReactNode;
  description: string;
};

/**
 * Stripe stands connected to the organization through Kaiten's app, whatever this
 * return from Stripe did not do: the way on is the connector's page, where a
 * reconnection starts if one is wanted, never a new authorization from here, which
 * would re-authorize a working connection.
 */
export function StripeAppConnected({
  children,
  description,
}: StripeAppConnectedProps) {
  const { t } = useTranslation();

  return (
    <StripeAppCallbackCard
      description={description}
      icon={<CircleCheck className="size-5 text-success-subtle-foreground" />}
      linkLabel={t('Cloud.StripeApp.Callback.openConnector')}
      testId="stripe-app-connected"
      title={t('Cloud.StripeApp.Callback.connectedTitle')}
    >
      {children}
    </StripeAppCallbackCard>
  );
}
