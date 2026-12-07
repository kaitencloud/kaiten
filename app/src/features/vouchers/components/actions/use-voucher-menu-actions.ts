import { useNavigate } from '@tanstack/react-router';
import { Archive, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Voucher } from '@/api-client';
import {
  useBillingCapabilities,
  useBillingFeatureAccess,
  useCanPerform,
} from '@/domains/billing';
import type { PageMenuAction } from '@/functionals/page';
import { useDeleteVoucher } from '../../hooks/use-delete-voucher';
import { useVoucherTransitions } from '../../hooks/use-voucher-transitions';
import {
  VOUCHER_DELETE_KEYS,
  VOUCHER_TRANSITION_KEYS,
} from '../../utils/voucher-labels';

/**
 * The actions of `VoucherActions`, for the header's menu on a phone: the same
 * guards, the same words, the same confirmations, the same operations.
 */
export function useVoucherMenuActions(voucher: Voucher): PageMenuAction[] {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const mayUpdate = useBillingFeatureAccess(
    'vouchers.update',
    'vouchers',
  ).allowed;
  const mayCreate = useBillingFeatureAccess(
    'vouchers.create',
    'vouchers',
  ).allowed;
  const mayDelete = useCanPerform('vouchers.delete');
  const mayPublish = useCanPerform('vouchers.publish');
  const mayArchive = useCanPerform('vouchers.archive');
  const featureOn = useBillingCapabilities().has('vouchers');
  const deletion = useDeleteVoucher(voucher.id);
  const { archive, publish } = useVoucherTransitions(voucher.id);
  const transitionPending = archive.isPending || publish.isPending;
  const draft = voucher.status === 'DRAFT';
  const published = voucher.status === 'ACTIVE';
  const words = { name: voucher.name, version: undefined };
  const confirmWords = (
    keys: Record<'confirm' | 'description' | 'title', string>,
  ) => ({
    title: t(keys.title, words),
    description: t(keys.description),
    cancelLabel: t('Common.cancel'),
    confirmLabel: t(keys.confirm),
  });
  const actions: PageMenuAction[] = [];

  if (mayUpdate && draft) {
    actions.push({
      id: 'edit',
      label: t('Common.edit'),
      icon: Pencil,
      onSelect: () =>
        void navigate({
          to: '/catalog/vouchers/$voucherId/edit',
          params: { voucherId: voucher.id },
        }),
    });
  }
  if (mayUpdate && published) {
    actions.push({
      id: 'edit',
      label: t('Common.edit'),
      icon: Pencil,
      onSelect: () =>
        void navigate({
          to: '.',
          search: (previous) => ({ ...previous, mode: 'configure' as const }),
        }),
    });
  }
  if (mayCreate && voucher.voucherType === 'PRICE' && !draft) {
    actions.push({
      id: 'add-boost',
      label: t('Pages.Vouchers.Actions.addBoost'),
      icon: Plus,
      onSelect: () =>
        void navigate({
          to: '/catalog/vouchers/new',
          search: { boostFor: voucher.id },
        }),
    });
  }
  if (mayDelete && voucher.redemptionsCount === 0) {
    actions.push({
      id: 'delete',
      label: t(VOUCHER_DELETE_KEYS.label),
      icon: Trash2,
      destructive: true,
      disabled: deletion.isPending,
      confirm: confirmWords(VOUCHER_DELETE_KEYS),
      onSelect: () => deletion.mutate({ path: { voucherId: voucher.id } }),
    });
  }
  if (draft && mayPublish && featureOn) {
    actions.push({
      id: 'publish',
      label: t(VOUCHER_TRANSITION_KEYS.publish.label),
      icon: Send,
      disabled: transitionPending,
      confirm: confirmWords(VOUCHER_TRANSITION_KEYS.publish),
      onSelect: () => publish.mutate({ path: { voucherId: voucher.id } }),
    });
  }
  if (voucher.status !== 'ARCHIVED' && mayArchive) {
    actions.push({
      id: 'archive',
      label: t(VOUCHER_TRANSITION_KEYS.archive.label),
      icon: Archive,
      destructive: true,
      disabled: transitionPending,
      confirm: confirmWords(VOUCHER_TRANSITION_KEYS.archive),
      onSelect: () => archive.mutate({ path: { voucherId: voucher.id } }),
    });
  }

  return actions;
}
