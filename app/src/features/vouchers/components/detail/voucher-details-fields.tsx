import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { Voucher } from '@/api-client';
import { InlineText } from '@/functionals/inline-edit';
import type { SaveVoucherFields } from '../../hooks/use-save-voucher-fields';
import {
  getVoucherEditErrors,
  type VoucherEditValues,
  voucherToEditValues,
} from '../../schemas';

export type VoucherFieldProps = {
  voucher: Voucher;
  onSaveFields: SaveVoucherFields;
  disabled: boolean;
};

/**
 * What is wrong with one value of a published voucher, in words, or `null`. The
 * rules are the ones the edit of a published voucher has always run
 * (`getVoucherEditErrors`), the maximum under the redemptions made included, so
 * that the page refuses what the API would.
 */
export function validateVoucherField<TField extends keyof VoucherEditValues>(
  t: TFunction,
  voucher: Voucher,
  field: TField,
  value: VoucherEditValues[TField],
): string | null {
  const message = getVoucherEditErrors(
    { ...voucherToEditValues(voucher), [field]: value },
    voucher,
  )?.[field];

  return message ? t(message) : null;
}

function renderName(name: string) {
  return name;
}

export function VoucherNameField({
  voucher,
  onSaveFields,
  disabled,
}: VoucherFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      disabled={disabled}
      label={t('Pages.Vouchers.Detail.inlineEdit.editName')}
      fieldLabel={t('Pages.Vouchers.Wizard.Labels.name')}
      value={voucher.name}
      renderValue={renderName}
      validate={(name) => validateVoucherField(t, voucher, 'name', name)}
      onSave={(name) => onSaveFields({ name })}
    />
  );
}

function DescriptionValue({ description }: { description: string }) {
  const { t } = useTranslation();

  return description ? (
    description
  ) : (
    <span className="font-normal text-muted-foreground">
      {t('Pages.Vouchers.Detail.inlineEdit.addDescription')}
    </span>
  );
}

function renderDescription(description: string) {
  return <DescriptionValue description={description} />;
}

/** Emptied, the voucher has no description. */
export function VoucherDescriptionField({
  voucher,
  onSaveFields,
  disabled,
}: VoucherFieldProps) {
  const { t } = useTranslation();

  return (
    <InlineText
      multiline
      disabled={disabled}
      label={t('Pages.Vouchers.Detail.inlineEdit.editDescription')}
      fieldLabel={t('Pages.Vouchers.Wizard.Labels.description')}
      value={voucher.description ?? ''}
      renderValue={renderDescription}
      validate={(description) =>
        validateVoucherField(t, voucher, 'description', description)
      }
      onSave={(description) => onSaveFields({ description })}
    />
  );
}
