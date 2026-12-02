import { TriangleAlert } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

type FeatureRefusalAlertProps = {
  /** The translation key of the sentence: one of the refusals no field of the form can cause. */
  messageKey: string;
};

/**
 * A refusal of the API that no field of the form can be blamed for, above the buttons: the
 * form sends the stored slug and never a stage, so there is nothing to type to mend it. It
 * does not block the form, which can be sent again. It sits at the foot of a panel that
 * scrolls, so it is scrolled into view when it appears.
 */
export function FeatureRefusalAlert({ messageKey }: FeatureRefusalAlertProps) {
  const { t } = useTranslation();
  const alert = useRef<HTMLDivElement>(null);

  useEffect(() => {
    alert.current?.scrollIntoView?.({ block: 'nearest' });
  }, [messageKey]);

  return (
    <Alert data-testid="feature-refusal" ref={alert} variant="destructive">
      <TriangleAlert />
      <AlertTitle>
        {t('Pages.Features.Mutation.Form.Refusals.title')}
      </AlertTitle>
      <AlertDescription>
        <p>{t(messageKey)}</p>
      </AlertDescription>
    </Alert>
  );
}
