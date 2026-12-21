import { useTranslation } from 'react-i18next';
import {
  InlineNumber,
  type InlineNumberValue,
} from '@/functionals/inline-edit';
import { addonFormSchema } from '../../schemas';
import { type AddonFieldProps, validateWith } from './addon-details-fields';

/**
 * The most units an instance can hold, edited in place; empty is unbounded. It
 * may be lowered under what an instance holds already: the API lets it be and
 * the instances keep the quantities they hold, so the change goes as it is.
 */
export function AddonMaxQuantityField({
  addon,
  onSaveFields,
  disabled,
}: AddonFieldProps) {
  const { t } = useTranslation();

  function renderMaxQuantity(value: InlineNumberValue) {
    return value == null ? t('Pages.Addons.Detail.unbounded') : value;
  }

  // The rule is the creation form's, which takes an empty field as `NaN`.
  function validate(value: InlineNumberValue) {
    return validateWith(
      addonFormSchema.shape.maxQuantity,
      t,
      value ?? Number.NaN,
    );
  }

  return (
    <InlineNumber
      disabled={disabled}
      label={t('Pages.Addons.Detail.inlineEdit.editMaxQuantity')}
      fieldLabel={t('Pages.Addons.Form.Labels.maxQuantity')}
      placeholder={t('Pages.Addons.Form.Placeholders.maxQuantity')}
      description={t('Pages.Addons.Form.Descriptions.maxQuantity')}
      min={1}
      value={addon.maxQuantity ?? null}
      renderValue={renderMaxQuantity}
      validate={validate}
      onSave={(maxQuantity) =>
        onSaveFields({ maxQuantity: maxQuantity ?? undefined })
      }
    />
  );
}
