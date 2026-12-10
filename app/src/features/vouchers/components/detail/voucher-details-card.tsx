import { useTranslation } from 'react-i18next';
import type { Voucher } from '@/api-client';
import {
  formatUtcDate,
  isVoucherScheduled,
  useBillingFeatureAccess,
  VoucherStatusBadge,
  VoucherTypeBadge,
} from '@/domains/billing';
import { DetailCard } from '@/functionals/detail-card';
import { useSaveVoucherFields } from '../../hooks/use-save-voucher-fields';
import {
  VoucherDescriptionField,
  VoucherNameField,
} from './voucher-details-fields';
import { VoucherExpiresAtField } from './voucher-expires-at-field';
import { VoucherMaxRedemptionsField } from './voucher-max-redemptions-field';

type VoucherDetailsCardProps = {
  voucher: Voucher;
};

/**
 * The few figures that place the voucher: its name and description, its kind, its
 * state, how many times it was redeemed of how many it can be, until when it can be,
 * and when it was made and last changed.
 *
 * The API lets four of them change once the voucher is published -- its name, its
 * description, the most it can be redeemed and the end of its window -- and they are
 * edited in place, each on its own. A draft is finished in the wizard that made it,
 * and a voucher the API closed or that was archived, like a session that may not
 * update vouchers, reads them as plain text. The state read here is the stored one:
 * a voucher past its window still takes the changes that lift it.
 */
export function VoucherDetailsCard({ voucher }: VoucherDetailsCardProps) {
  const { i18n, t } = useTranslation();
  const scheduled = voucher.status === 'ACTIVE' && isVoucherScheduled(voucher);
  const onSaveFields = useSaveVoucherFields(voucher);
  const mayUpdate = useBillingFeatureAccess(
    'vouchers.update',
    'vouchers',
  ).allowed;
  const editable = mayUpdate && voucher.status === 'ACTIVE';
  const fieldProps = { voucher, onSaveFields, disabled: !editable };

  return (
    <DetailCard>
      <DetailCard.Header>
        <DetailCard.Title>
          {t('Pages.Vouchers.Detail.Details.title')}
        </DetailCard.Title>
        <DetailCard.Description>
          {t('Pages.Vouchers.Detail.Details.description')}
        </DetailCard.Description>
      </DetailCard.Header>
      <DetailCard.Content>
        <DetailCard.Rows>
          <DetailCard.Row
            label={t('Pages.Vouchers.Detail.Fields.name')}
            value={<VoucherNameField {...fieldProps} />}
          />
          {voucher.description || editable ? (
            <DetailCard.Row
              align="start"
              label={t('Pages.Vouchers.Detail.Fields.description')}
              value={<VoucherDescriptionField {...fieldProps} />}
            />
          ) : null}
          <DetailCard.Row
            label={t('Pages.Vouchers.Detail.Fields.type')}
            value={<VoucherTypeBadge type={voucher.voucherType} />}
          />
          <DetailCard.Row
            label={t('Pages.Vouchers.Detail.Fields.status')}
            value={
              <span className="flex items-center justify-end gap-2">
                {scheduled && voucher.startsAt ? (
                  <span className="text-xs font-normal text-muted-foreground">
                    {t('Pages.Vouchers.List.startsOn', {
                      date: formatUtcDate(voucher.startsAt, i18n.language),
                    })}
                  </span>
                ) : null}
                <VoucherStatusBadge voucher={voucher} />
              </span>
            }
          />
          <DetailCard.Row
            label={t('Pages.Vouchers.Detail.Fields.redeemed')}
            value={<VoucherMaxRedemptionsField {...fieldProps} />}
          />
          <DetailCard.Row
            label={t('Pages.Vouchers.Detail.Fields.expiresAt')}
            value={<VoucherExpiresAtField {...fieldProps} />}
          />
          <DetailCard.Row
            label={t('Pages.Vouchers.Detail.Fields.created')}
            value={formatUtcDate(voucher.createdAt, i18n.language)}
          />
          <DetailCard.Row
            label={t('Pages.Vouchers.Detail.Fields.updated')}
            value={formatUtcDate(voucher.updatedAt, i18n.language)}
          />
        </DetailCard.Rows>
      </DetailCard.Content>
    </DetailCard>
  );
}
