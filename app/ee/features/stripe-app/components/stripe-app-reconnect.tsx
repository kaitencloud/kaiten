import { ExternalLink, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useActionAccess, useBillingProvider } from '@/domains/billing';
import { getApiErrorMessage } from '@/lib/errors';
import { useStripeAppAuthorization } from '../hooks/use-stripe-app-authorization';
import { initialMode, offeredModes } from '../utils/stripe-app-modes';

type StripeAppReconnectProps = {
  /** The mode of the account the lost connection reached, when it is known. */
  livemode: boolean | undefined;
};

/**
 * Connects Stripe again through the Stripe App, after its connection was lost: in
 * the mode the lost connection reached, so that the same kind of account is asked
 * for, and Stripe asks the person to allow Kaiten's access once more. It sits in the
 * notice that says the connection was lost, so a refusal (the plan, a mode no longer
 * offered) is told in a toast, in the API's words. Nothing for a session that may not
 * write the settings, or where the app is offered in no mode.
 */
export function StripeAppReconnect({ livemode }: StripeAppReconnectProps) {
  const { t } = useTranslation();
  const { provider } = useBillingProvider('STRIPE');
  const { allowed: mayWrite } = useActionAccess('connector.settings.update');
  const authorization = useStripeAppAuthorization({
    onError: (error) => toast.error(getApiErrorMessage(error)),
  });
  const mode = initialMode(offeredModes(provider), livemode);

  if (!mayWrite || !mode) {
    return null;
  }

  return (
    <Button
      disabled={authorization.isStarting}
      onClick={() => authorization.start(mode === 'live')}
      size="sm"
      type="button"
    >
      {authorization.isStarting ? (
        <Loader2 className="animate-spin" />
      ) : (
        <ExternalLink />
      )}
      {t('Pages.Integrations.Connectors.Stripe.App.reconnect')}
    </Button>
  );
}
