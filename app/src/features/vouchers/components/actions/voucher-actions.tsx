import { Link } from '@tanstack/react-router';
import { Pencil, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Voucher } from '@/api-client';
import { Button } from '@/components/ui/button';
import { useBillingFeatureAccess } from '@/domains/billing';
import { VoucherDeleteAction } from './voucher-delete-action';
import { VoucherLifecycleAction } from './voucher-lifecycle-action';

type VoucherActionsProps = {
  voucher: Voucher;
};

/**
 * What can be done to a voucher in the state it is stored in: a draft is finished in the
 * wizard that made it, published, or archived; a published one is archived, its name,
 * description, end date and maximum being edited in place in its Details card; the ones
 * the API closed (fully redeemed, expired) and the archived ones can only be read. A
 * discount offers the boost that goes with it. One no instance redeemed can be deleted,
 * whatever its state.
 */
export function VoucherActions({ voucher }: VoucherActionsProps) {
  const { t } = useTranslation();
  const mayUpdate = useBillingFeatureAccess(
    'vouchers.update',
    'vouchers',
  ).allowed;
  const mayCreate = useBillingFeatureAccess(
    'vouchers.create',
    'vouchers',
  ).allowed;
  const draft = voucher.status === 'DRAFT';

  return (
    <div className="flex flex-wrap items-center gap-2">
      {mayUpdate && draft ? (
        <Button
          nativeButton={false}
          render={
            <Link
              data-voucher-edit
              params={{ voucherId: voucher.id }}
              to="/catalog/vouchers/$voucherId/edit"
            >
              <Pencil className="size-3" />
              {t('Common.edit')}
            </Link>
          }
          role="link"
          size="sm"
          variant="outline"
        />
      ) : null}
      {mayCreate &&
      voucher.voucherType === 'PRICE' &&
      voucher.status !== 'DRAFT' ? (
        <Button
          nativeButton={false}
          render={
            <Link search={{ boostFor: voucher.id }} to="/catalog/vouchers/new">
              <Plus className="size-3" />
              {t('Pages.Vouchers.Actions.addBoost')}
            </Link>
          }
          role="link"
          size="sm"
          variant="outline"
        />
      ) : null}
      <VoucherDeleteAction voucher={voucher} />
      {draft ? (
        <VoucherLifecycleAction transition="publish" voucher={voucher} />
      ) : null}
      {voucher.status !== 'ARCHIVED' ? (
        <VoucherLifecycleAction transition="archive" voucher={voucher} />
      ) : null}
    </div>
  );
}
