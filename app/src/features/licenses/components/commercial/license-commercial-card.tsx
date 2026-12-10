import { type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { License } from '@/api-client';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useBillingCapabilities, useCanPerform } from '@/domains/billing';
import { useSaveLicenseCommercialFields } from '../../hooks/use-save-license-commercial-fields';
import {
  LicenseCtaUrlField,
  LicensePaymentMethodField,
  LicensePricingTypeField,
} from './license-commercial-fields';
import { LicenseTrialField } from './license-trial-field';

type LicenseCommercialCardProps = {
  license: License;
};

// A field is a group named by its label, so that its value is read with it.
// `group/detail-row` shows the pencil of its editor when the field is hovered;
// the room on the right holds that pencil beside a value that fills the line.
function Field({ children, label }: { children: ReactNode; label: string }) {
  const labelId = useId();

  return (
    <div
      aria-labelledby={labelId}
      className="group/detail-row space-y-2"
      role="group"
    >
      <span className="text-sm font-medium text-muted-foreground" id={labelId}>
        {label}
      </span>
      <div className="pr-8 text-sm">{children}</div>
    </div>
  );
}

/**
 * How a version is sold, on its Overview tab: the pricing type, the trial, the
 * payment method and the call-to-action URL, each edited in place and saved on
 * its own. It is billing's: where billing is not there it is not rendered, and a
 * session that may not write licenses reads the terms as plain text.
 */
export function LicenseCommercialCard({ license }: LicenseCommercialCardProps) {
  const { t } = useTranslation();
  const { isEnabled } = useBillingCapabilities();
  const readOnly = !useCanPerform('license.updateCommercialFields');
  const onSaveFields = useSaveLicenseCommercialFields(license);

  if (!isEnabled) {
    return null;
  }
  const fieldProps = { license, onSaveFields, disabled: readOnly };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Pages.Licenses.Commercial.cardTitle')}</CardTitle>
        <CardDescription>
          {t('Pages.Licenses.Commercial.cardDescription')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label={t('Pages.Licenses.Commercial.Fields.pricingType')}>
            <LicensePricingTypeField {...fieldProps} />
          </Field>
          <Field label={t('Pages.Licenses.Commercial.Fields.trial')}>
            <LicenseTrialField {...fieldProps} />
          </Field>
          <Field label={t('Pages.Licenses.Commercial.Fields.paymentMethod')}>
            <LicensePaymentMethodField {...fieldProps} />
          </Field>
          <Field label={t('Pages.Licenses.Commercial.Fields.ctaUrl')}>
            <LicenseCtaUrlField {...fieldProps} />
          </Field>
        </div>
      </CardContent>
    </Card>
  );
}
