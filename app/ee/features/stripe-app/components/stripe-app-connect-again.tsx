import { ExternalLink, Loader2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  ProblemAlert,
  useActionAccess,
  useBillingProvider,
} from '@/domains/billing';
import { useStripeAppAuthorization } from '../hooks/use-stripe-app-authorization';
import {
  initialMode,
  offeredModes,
  type StripeMode,
} from '../utils/stripe-app-modes';
import { ModeChoice } from './stripe-app-mode-choice';
import { StripeAppNotConnected } from './stripe-app-not-connected';

type StripeAppConnectAgainProps = {
  /** What went before, above the choice of account. */
  children?: ReactNode;
  description: string;
};

/**
 * Stripe was not connected, and the app is installed in the account the person chose:
 * connecting again is the way on. It starts a new authorization, as the connector's
 * card does (the API's link, then Stripe), and Stripe, where the app is installed
 * already, asks only to confirm the account and sends a new code back. Which mode the
 * installed account was in is not known here, so the choice is offered where the
 * deployment offers both, starting on the mode of a key that connects Stripe, else on
 * test. A refusal of the new authorization stays in the card. For a session that may
 * not write the settings, or where no mode is offered, only the way back is.
 */
export function StripeAppConnectAgain({
  children,
  description,
}: StripeAppConnectAgainProps) {
  const { t } = useTranslation();
  const { provider, standing } = useBillingProvider('STRIPE');
  const { allowed: mayWrite } = useActionAccess('connector.settings.update');
  const authorization = useStripeAppAuthorization();
  const [chosen, setChosen] = useState<StripeMode>();
  const modes = offeredModes(provider);
  const mode =
    chosen && modes.includes(chosen)
      ? chosen
      : initialMode(
          modes,
          standing.state === 'connected' ? standing.livemode : undefined,
        );

  if (!mayWrite || !mode) {
    return (
      <StripeAppNotConnected description={description}>
        {children}
      </StripeAppNotConnected>
    );
  }
  const start = () => authorization.start(mode === 'live');
  const choice =
    modes.length > 1 ? (
      <ModeChoice
        disabled={authorization.isStarting}
        mode={mode}
        modes={modes}
        onChange={(next) => {
          authorization.reset();
          setChosen(next);
        }}
      />
    ) : null;
  const refusal = authorization.failure ? (
    <ProblemAlert error={authorization.failure} onRetry={start} />
  ) : null;

  return (
    <StripeAppNotConnected
      action={
        <Button
          disabled={authorization.isStarting}
          onClick={start}
          type="button"
        >
          {authorization.isStarting ? (
            <Loader2 className="animate-spin" />
          ) : (
            <ExternalLink />
          )}
          {t('Cloud.StripeApp.Callback.connectAgain')}
        </Button>
      }
      description={description}
    >
      {children || choice || refusal ? (
        <>
          {children}
          {choice}
          {refusal}
        </>
      ) : null}
    </StripeAppNotConnected>
  );
}
