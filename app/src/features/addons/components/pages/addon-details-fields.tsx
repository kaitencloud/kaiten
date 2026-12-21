import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';
import type { Addon } from '@/api-client';
import { InlineSelect, InlineText } from '@/functionals/inline-edit';
import type {
  SaveAddonFields,
  SaveAddonIncreaseBilling,
} from '../../hooks/use-save-addon-fields';
import { addonFormSchema } from '../../schemas';
import type { AddonIncreaseBilling } from '../../types';
import { INCREASE_BILLING_LABEL_KEYS } from '../../utils/addon-labels';

export type AddonFieldProps = {
  addon: Addon;
  onSaveFields: SaveAddonFields;
  disabled: boolean;
};

const INCREASE_BILLINGS: readonly AddonIncreaseBilling[] = [
  'TRUE_UP',
  'NEXT_BOUNDARY',
];

/**
 * Checks a value against the rule of the creation form, so that both accept the
 * same values. The messages of those rules are translation keys.
 */
export function validateWith(schema: z.ZodType, t: TFunction, value: unknown) {
  const result = schema.safeParse(value);

  return result.success ? null : t(result.error.issues[0]?.message ?? '');
}

function renderText(value: string) {
  return value;
}

function renderDescription(description: string) {
  return description || '-';
}

/** Every version of the family shares the name: the API keeps it per version. */
export function AddonNameField({
  addon,
  onSaveFields,
  disabled,
}: AddonFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      disabled={disabled}
      label={t('Pages.Addons.Detail.inlineEdit.editName')}
      fieldLabel={t('Pages.Addons.Form.Labels.name')}
      placeholder={t('Pages.Addons.Form.Placeholders.name')}
      value={addon.name}
      renderValue={renderText}
      validate={(name) => validateWith(addonFormSchema.shape.name, t, name)}
      onSave={(name) => onSaveFields({ name })}
    />
  );
}

/**
 * The number of the version is the API's; its name is not. Emptied, the name
 * goes back to the one the API gives (“Version - {n}”).
 */
export function AddonVersionNameField({
  addon,
  onSaveFields,
  disabled,
}: AddonFieldProps) {
  const { t } = useTranslation();

  function renderVersion(versionName: string) {
    return versionName
      ? `${addon.version} (${versionName})`
      : String(addon.version);
  }

  return (
    <InlineText
      disabled={disabled}
      label={t('Pages.Addons.Detail.inlineEdit.editVersionName')}
      fieldLabel={t('Pages.Addons.Form.Labels.versionName')}
      placeholder={t('Pages.Addons.Form.Placeholders.versionName')}
      value={addon.versionName}
      renderValue={renderVersion}
      validate={(versionName) =>
        validateWith(addonFormSchema.shape.versionName, t, versionName)
      }
      onSave={(versionName) =>
        onSaveFields({ versionName: versionName || undefined })
      }
    />
  );
}

export function AddonDescriptionField({
  addon,
  onSaveFields,
  disabled,
}: AddonFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      multiline
      disabled={disabled}
      label={t('Pages.Addons.Detail.inlineEdit.editDescription')}
      fieldLabel={t('Pages.Addons.Form.Labels.description')}
      placeholder={t('Pages.Addons.Form.Placeholders.description')}
      value={addon.description}
      renderValue={renderDescription}
      validate={(description) =>
        validateWith(addonFormSchema.shape.description, t, description)
      }
      onSave={(description) => onSaveFields({ description })}
    />
  );
}

function getIncreaseBillingValue(option: AddonIncreaseBilling) {
  return option;
}

type AddonIncreaseBillingFieldProps = {
  addon: Addon;
  onSaveIncreaseBilling: SaveAddonIncreaseBilling;
  disabled: boolean;
};

/**
 * How a mid-period increase is billed is the family's: a change here applies to
 * every version of the add-on, which the note under the choices says.
 */
export function AddonIncreaseBillingField({
  addon,
  onSaveIncreaseBilling,
  disabled,
}: AddonIncreaseBillingFieldProps) {
  const { t } = useTranslation();

  function getIncreaseBillingLabel(option: AddonIncreaseBilling) {
    return t(INCREASE_BILLING_LABEL_KEYS[option]);
  }

  function renderIncreaseBilling(value: string | null | undefined) {
    return value && value in INCREASE_BILLING_LABEL_KEYS
      ? getIncreaseBillingLabel(value as AddonIncreaseBilling)
      : value;
  }

  return (
    <InlineSelect
      disabled={disabled}
      label={t('Pages.Addons.Detail.inlineEdit.editIncreaseBilling')}
      fieldLabel={t('Pages.Addons.Form.Labels.increaseBilling')}
      value={addon.increaseBilling}
      options={INCREASE_BILLINGS}
      getOptionValue={getIncreaseBillingValue}
      getOptionLabel={getIncreaseBillingLabel}
      renderValue={renderIncreaseBilling}
      hint={t('Pages.Addons.Form.Descriptions.increaseBilling')}
      contentClassName="w-80"
      onSave={(increaseBilling) =>
        onSaveIncreaseBilling(increaseBilling as AddonIncreaseBilling)
      }
    />
  );
}
