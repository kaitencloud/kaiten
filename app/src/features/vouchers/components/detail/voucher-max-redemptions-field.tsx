import { useTranslation } from 'react-i18next';
import {
  InlineNumber,
  type InlineNumberValue,
} from '@/functionals/inline-edit';
import {
  type VoucherFieldProps,
  validateVoucherField,
} from './voucher-details-fields';

/**
 * How many times the voucher was redeemed, of how many it can be: the most it can
 * be redeemed is edited in place, never under the redemptions already made, and
 * an empty field lifts the limit.
 */
export function VoucherMaxRedemptionsField({
  voucher,
  onSaveFields,
  disabled,
}: VoucherFieldProps) {
  const { t } = useTranslation();

  function renderRedeemed(maxRedemptions: InlineNumberValue) {
    return maxRedemptions == null
      ? t('Pages.Vouchers.List.redeemedUnbounded', {
          count: voucher.redemptionsCount,
        })
      : t('Pages.Vouchers.List.redeemed', {
          count: voucher.redemptionsCount,
          max: maxRedemptions,
        });
  }

  function validate(maxRedemptions: InlineNumberValue) {
    return validateVoucherField(
      t,
      voucher,
      'maxRedemptions',
      maxRedemptions ?? Number.NaN,
    );
  }

  return (
    <InlineNumber
      disabled={disabled}
      label={t('Pages.Vouchers.Detail.inlineEdit.editMaxRedemptions')}
      fieldLabel={t('Pages.Vouchers.Wizard.Labels.maxRedemptions')}
      description={t('Pages.Vouchers.Edit.Descriptions.maxRedemptions', {
        count: voucher.redemptionsCount,
      })}
      min={1}
      contentClassName="w-80"
      value={voucher.maxRedemptions ?? null}
      renderValue={renderRedeemed}
      validate={validate}
      onSave={(maxRedemptions) =>
        onSaveFields({ maxRedemptions: maxRedemptions ?? Number.NaN })
      }
    />
  );
}
