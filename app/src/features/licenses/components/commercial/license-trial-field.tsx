import { useTranslation } from 'react-i18next';
import {
  InlineNumber,
  type InlineNumberValue,
} from '@/functionals/inline-edit';
import {
  licenseCommercialFormSchema,
  licenseToCommercialFormValues,
} from '../../schemas/license-commercial.schema';
import {
  type CommercialFieldProps,
  validateCommercialField,
} from './license-commercial-fields';

// The form keeps the days as text: empty is no trial.
const toDays = (text: string): InlineNumberValue =>
  text.trim() === '' ? null : Number(text);
const toText = (days: InlineNumberValue) => (days == null ? '' : String(days));

function TrialValue({ days }: { days: InlineNumberValue }) {
  const { t } = useTranslation();

  return days == null
    ? t('Pages.Licenses.Commercial.Values.noTrial')
    : t('Pages.Licenses.Commercial.Values.trialDays', { count: days });
}

function renderTrial(days: InlineNumberValue) {
  return <TrialValue days={days} />;
}

/**
 * The trial a subscription to the version starts with, in days; emptied, it is
 * cleared. The rules of the form (a whole number from 1 to 365) say what is
 * refused.
 */
export function LicenseTrialField({
  license,
  onSaveFields,
  disabled,
}: CommercialFieldProps) {
  const { t } = useTranslation();

  function validate(days: InlineNumberValue) {
    return validateCommercialField(
      licenseCommercialFormSchema.shape.trialPeriodDays,
      t,
      toText(days),
    );
  }

  return (
    <InlineNumber
      iconPosition="end"
      align="start"
      contentClassName="w-80"
      disabled={disabled}
      label={t('Pages.Licenses.Commercial.inlineEdit.editTrial')}
      fieldLabel={t('Pages.Licenses.Commercial.Fields.trial')}
      placeholder={t('Pages.Licenses.Commercial.Form.Placeholders.trial')}
      description={t('Pages.Licenses.Commercial.Form.Descriptions.trial')}
      min={1}
      max={365}
      value={toDays(licenseToCommercialFormValues(license).trialPeriodDays)}
      renderValue={renderTrial}
      validate={validate}
      onSave={(days) => onSaveFields({ trialPeriodDays: toText(days) })}
    />
  );
}
