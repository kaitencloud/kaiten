import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { Voucher } from '@/api-client';
import { invalidateVoucherQueries } from '@/domains/billing';
import { saveVoucherOnFresh } from '../queries';
import {
  type VoucherEditValues,
  voucherToEditBody,
  voucherToEditValues,
} from '../schemas';

export type SaveVoucherFields = (
  changes: Partial<VoucherEditValues>,
) => Promise<void>;

/**
 * Saves a member of a published voucher edited in place on its page: its name, its
 * description, the end of its window or the most it can be redeemed. The API takes
 * the whole voucher and compares every other member with what it holds, so the
 * body restates the voucher (`voucherToEditBody`), and it is sent on the voucher
 * read again (`saveVoucherOnFresh`): only what `changes` holds is put on top of
 * it, and a name or an end another tab saved stays. A voucher deleted meanwhile
 * is refused by the read, and nothing is written.
 *
 * It toasts nothing: the editor that called it says the change was saved, or why
 * it was not.
 */
export function useSaveVoucherFields(voucher: Voucher): SaveVoucherFields {
  const queryClient = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: saveVoucherOnFresh,
    onSuccess: () => invalidateVoucherQueries(queryClient, voucher.id),
  });

  return useCallback(
    async (changes) => {
      // The voucher as the page shows it builds both bodies, so they differ by
      // `changes` only.
      const opened = voucherToEditValues(voucher);

      await mutateAsync({
        edited: voucherToEditBody(voucher, { ...opened, ...changes }),
        opened: voucherToEditBody(voucher, opened),
        voucherId: voucher.id,
      });
    },
    [voucher, mutateAsync],
  );
}
