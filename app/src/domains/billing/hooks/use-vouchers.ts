import { useQuery } from '@tanstack/react-query';
import type { Voucher } from '@/api-client';
import { useBillingCapabilities } from '../queries/billing-capabilities';
import { vouchersQueryOptions } from '../queries/vouchers-query-options';
import { useCanPerform } from './use-can-perform';

export type VouchersReading =
  | { status: 'pending' }
  | { status: 'unavailable' }
  | { status: 'ready'; vouchers: Voucher[] };

/** Optional catalogue read: never sent without billing and read:vouchers, never an error UI. */
export function useVouchers({
  enabled: readEnabled = true,
}: { enabled?: boolean } = {}): VouchersReading {
  const { isEnabled, isPending: isBillingPending } = useBillingCapabilities();
  const mayRead = useCanPerform('vouchers.list');
  const enabled = readEnabled && isEnabled && mayRead;
  const { data, isError } = useQuery({ ...vouchersQueryOptions, enabled });
  if (!readEnabled) return { status: 'unavailable' };
  if (isBillingPending) return { status: 'pending' };
  if (!enabled || isError) return { status: 'unavailable' };
  return data
    ? { status: 'ready', vouchers: data.items ?? [] }
    : { status: 'pending' };
}
