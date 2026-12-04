import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, useRouterState } from '@tanstack/react-router';
import { z } from 'zod';
import { BillingNotFound, requireBillingCapability } from '@/domains/billing';
import {
  VoucherDetailPage,
  VoucherEditDialog,
  voucherQueryOptions,
} from '@/features/vouchers';
import { useRouteDialog } from '@/hooks/use-route-dialog';

// `?mode=configure` opens the dialog a published voucher is changed in, as it opens the
// edit dialog of the other detail pages.
const voucherDetailSearchSchema = z
  .object({ mode: z.enum(['configure']).optional() })
  .loose();

export const Route = createFileRoute('/catalog/vouchers/$voucherId/')({
  component: VoucherDetailRoute,
  notFoundComponent: BillingNotFound,
  validateSearch: (search) => voucherDetailSearchSchema.parse(search),
  beforeLoad: async ({ context, search }) => {
    if (search.mode === 'configure') {
      await requireBillingCapability(context.queryClient, 'vouchers');
    }
  },
});

function VoucherDetailRoute() {
  const { voucherId } = Route.useParams();
  const { mode } = Route.useSearch();
  const { data: voucher } = useSuspenseQuery(voucherQueryOptions(voucherId));

  // The path the dialog stands over is the one the person is on, and the page beneath it is that
  // path without `mode`.
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const dialog = useRouteDialog({ pathname, search: { mode: 'configure' } });
  const closeConfigure = () => {
    dialog.leave({
      search: (previous) => ({ ...previous, mode: undefined }),
      to: '.',
    });
  };

  return (
    <VoucherDetailPage voucherId={voucherId}>
      {mode === 'configure' ? (
        <VoucherEditDialog onClose={closeConfigure} voucher={voucher} />
      ) : null}
    </VoucherDetailPage>
  );
}
