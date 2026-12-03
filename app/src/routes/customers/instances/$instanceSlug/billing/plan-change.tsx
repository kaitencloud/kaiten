import { createFileRoute } from '@tanstack/react-router';
import { ActionGate } from '@/domains/billing';
import { SchedulePlanChangeDialog } from '@/features/instances';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute(
  '/customers/instances/$instanceSlug/billing/plan-change',
)({
  component: SchedulePlanChangeRoute,
  pendingComponent: () => null,
});

function SchedulePlanChangeRoute() {
  const { instanceSlug } = Route.useParams();
  // The path of this route, built from its param and not the router's current one: the dialog is
  // still drawn while the page the person went back to loads. `Route.fullPath` holds
  // `$instanceSlug`, which no address equals.
  const dialog = useRouteDialog({
    pathname: `/customers/instances/${instanceSlug}/billing/plan-change`,
  });

  return (
    <ActionGate action="subscription.schedulePlanChange">
      <SchedulePlanChangeDialog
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
