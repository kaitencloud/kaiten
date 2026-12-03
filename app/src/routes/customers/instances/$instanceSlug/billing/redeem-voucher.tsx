import { createFileRoute } from '@tanstack/react-router';
import { ActionGate, requireBillingCapability } from '@/domains/billing';
import { RedeemVoucherDialog } from '@/features/instances';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute(
  '/customers/instances/$instanceSlug/billing/redeem-voucher',
)({
  component: RedeemVoucherRoute,
  // The tab's own guard has let billing through; this dialog also needs the vouchers,
  // which a release may not have.
  beforeLoad: async ({ context }) => {
    await requireBillingCapability(context.queryClient, 'vouchers');
  },
  pendingComponent: () => null,
});

function RedeemVoucherRoute() {
  const { instanceSlug } = Route.useParams();
  // The path of this route, built from its param and not the router's current one: the dialog is
  // still drawn while the page the person went back to loads. `Route.fullPath` holds
  // `$instanceSlug`, which no address equals.
  const dialog = useRouteDialog({
    pathname: `/customers/instances/${instanceSlug}/billing/redeem-voucher`,
  });

  return (
    <ActionGate action="instance.vouchers.redeem">
      <RedeemVoucherDialog
        onClose={() => {
          dialog.leave({
            params: { instanceSlug },
            to: '/customers/instances/$instanceSlug/billing',
          });
        }}
      />
    </ActionGate>
  );
}
