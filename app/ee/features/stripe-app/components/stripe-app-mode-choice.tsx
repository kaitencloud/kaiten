import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { StripeMode } from '../utils/stripe-app-modes';

type ModeChoiceProps = {
  disabled: boolean;
  mode: StripeMode;
  modes: readonly StripeMode[];
  onChange: (mode: StripeMode) => void;
};

/** Which kind of Stripe account to connect, where the deployment offers both. */
export function ModeChoice({
  disabled,
  mode,
  modes,
  onChange,
}: ModeChoiceProps) {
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
        {t('Cloud.StripeApp.modeLabel')}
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
        {t('Cloud.StripeApp.modeHint')}
      </p>
    </div>
  );
}
