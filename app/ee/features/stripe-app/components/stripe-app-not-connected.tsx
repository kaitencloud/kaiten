import { PlugZap } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StripeAppCallbackCard } from './stripe-app-callback-card';

type StripeAppNotConnectedProps = {
  /** The way forward, beside the way back, when there is one. */
  action?: ReactNode;
  children?: ReactNode;
  description?: string;
};

/**
 * Stripe was not connected: why, what can be done here, and the way back to the
 * connector, to start again.
 */
export function StripeAppNotConnected({
  action,
  children,
  description,
}: StripeAppNotConnectedProps) {
  const { t } = useTranslation();

  return (
    <StripeAppCallbackCard
      action={action}
      description={description}
      icon={<PlugZap className="size-5 text-muted-foreground" />}
      linkLabel={t('Cloud.StripeApp.Callback.back')}
      testId="stripe-app-not-connected"
      title={t('Cloud.StripeApp.Callback.title')}
    >
      {children}
    </StripeAppCallbackCard>
  );
}
