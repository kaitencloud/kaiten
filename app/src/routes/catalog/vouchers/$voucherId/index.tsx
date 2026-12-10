import { createFileRoute } from '@tanstack/react-router';
import { BillingNotFound } from '@/domains/billing';
import { VoucherDetailPage } from '@/features/vouchers';

// The page of a voucher. What a published voucher lets change (its name, its
// description, the most it can be redeemed and the end of its window) is edited in
// place on the page, so no address opens an edit dialog.
export const Route = createFileRoute('/catalog/vouchers/$voucherId/')({
  component: VoucherDetailRoute,
  notFoundComponent: BillingNotFound,
});

function VoucherDetailRoute() {
  const { voucherId } = Route.useParams();

  return <VoucherDetailPage voucherId={voucherId} />;
}
