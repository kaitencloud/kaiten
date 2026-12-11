import { allVouchersOptions } from '@/lib/api/all-billing-pages-query-options';

/** Every page of the voucher catalogue, with the generated key used by invalidation. */
export const vouchersQueryOptions = {
  ...allVouchersOptions(),
  retry: false,
  retryOnMount: false,
};
