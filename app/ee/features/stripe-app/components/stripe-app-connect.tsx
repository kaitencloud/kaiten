import { ExternalLink, Loader2, PlugZap } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter } from '@/components/ui/card';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  ProblemAlert,
  useActionAccess,
  useBillingProvider,
} from '@/domains/billing';
import { useStripeAppAuthorization } from '../hooks/use-stripe-app-authorization';
import {
  appOffer,
  initialMode,
  offeredModes,
  type StripeMode,
} from '../utils/stripe-app-modes';

type ModeChoiceProps = {
  disabled: boolean;
  mode: StripeMode;
  modes: readonly StripeMode[];
  onChange: (mode: StripeMode) => void;
};

/** Which kind of Stripe account to connect, where the deployment offers both. */
function ModeChoice({ disabled, mode, modes, onChange }: ModeChoiceProps) {
  const { t } = useTranslation();
  const labelId = useId();
  const hintId = useId();

  function renderMode(value: StripeMode) {
    return (
      <ToggleGroupItem key={value} value={value}>
        {t(`Pages.Integrations.Connectors.Stripe.Mode.${value}`)}
      </ToggleGroupItem>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium" id={labelId}>
        {t('Pages.Integrations.Connectors.Stripe.App.modeLabel')}
      </p>
      <ToggleGroup
        aria-describedby={hintId}
        aria-labelledby={labelId}
        disabled={disabled}
        onValueChange={([next]) => {
          if (next) onChange(next as StripeMode);
        }}
        size="sm"
        value={[mode]}
        variant="outline"
      >
        {modes.map(renderMode)}
      </ToggleGroup>
      <p className="text-xs text-muted-foreground" id={hintId}>
        {t('Pages.Integrations.Connectors.Stripe.App.modeHint')}
      </p>
    </div>
  );
}

type ConnectCardProps = {
  /** The mode of the key being replaced, when there is one. */
  livemode: boolean | undefined;
  modes: readonly StripeMode[];
  offer: 'connect' | 'replaceKey';
};

function ConnectCard({ livemode, modes, offer }: ConnectCardProps) {
  const { t } = useTranslation();
  const [mode, setMode] = useState(() => initialMode(modes, livemode));
  const authorization = useStripeAppAuthorization();
  const replacing = offer === 'replaceKey';

  if (!mode) {
    return null;
  }
  const start = () => authorization.start(mode === 'live');

  return (
    <Card data-offer={offer} data-testid="stripe-app-connect">
      <CardContent className="space-y-5">
        <div className="flex items-start gap-3">
          <PlugZap className="mt-0.5 size-5 shrink-0 text-primary-subtle-foreground" />
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="leading-none font-semibold">
                {t(
                  replacing
                    ? 'Pages.Integrations.Connectors.Stripe.App.replaceTitle'
                    : 'Pages.Integrations.Connectors.Stripe.App.title',
                )}
              </h2>
              {replacing ? null : (
                <Badge className="font-normal" variant="secondary">
                  {t('Pages.Integrations.Connectors.Stripe.App.recommended')}
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              {t(
                replacing
                  ? 'Pages.Integrations.Connectors.Stripe.App.replaceDescription'
                  : 'Pages.Integrations.Connectors.Stripe.App.description',
              )}
            </p>
          </div>
        </div>
        {modes.length > 1 ? (
          <ModeChoice
            disabled={authorization.isStarting}
            mode={mode}
            modes={modes}
            onChange={(next) => {
              authorization.reset();
              setMode(next);
            }}
          />
        ) : null}
        {authorization.failure ? (
          <ProblemAlert error={authorization.failure} onRetry={start} />
        ) : null}
      </CardContent>
      <CardFooter className="justify-end">
        {/* Replacing a key that works is a choice, not the next step: the button
            does not compete with the connection's own. */}
        <Button
          disabled={authorization.isStarting}
          onClick={start}
          type="button"
          variant={replacing ? 'outline' : 'default'}
        >
          {authorization.isStarting ? (
            <Loader2 className="animate-spin" />
          ) : (
            <ExternalLink />
          )}
          {t('Pages.Integrations.Connectors.Stripe.App.connect')}
        </Button>
      </CardFooter>
    </Card>
  );
}

/**
 * Kaiten Cloud's way to connect Stripe: through Kaiten's Stripe App, where the
 * person picks the account and allows Kaiten's access at Stripe, with no key to
 * create. Offered where Stripe can be connected, and where a key connects it, to
 * replace that key; never to a session that may not write the settings. It renders
 * nothing where the deployment offers the app in no mode, once the app connects
 * Stripe, and while the connection is lost, which its notice deals with.
 */
export function StripeAppConnect() {
  const { isPending, provider, standing } = useBillingProvider('STRIPE');
  const { allowed: mayWrite } = useActionAccess('connector.settings.update');
  const offer = isPending ? undefined : appOffer(standing, provider);
  const modes = offeredModes(provider);

  if (!offer || !mayWrite || modes.length === 0) {
    return null;
  }

  return (
    <ConnectCard
      livemode={standing.state === 'connected' ? standing.livemode : undefined}
      modes={modes}
      offer={offer}
    />
  );
}
