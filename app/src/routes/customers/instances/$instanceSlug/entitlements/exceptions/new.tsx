import { createFileRoute } from '@tanstack/react-router';
import { CreateExceptionDialog } from '@/features/instances';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute(
  '/customers/instances/$instanceSlug/entitlements/exceptions/new',
)({
  component: CreateExceptionRoute,
  pendingComponent: () => null,
});

function CreateExceptionRoute() {
  const { instanceSlug } = Route.useParams();
  // The path of this route, built from its param and not the router's current one: the dialog is
  // still drawn while the page the person went back to loads. `Route.fullPath` holds
  // `$instanceSlug`, which no address equals.
  const dialog = useRouteDialog({
    pathname: `/customers/instances/${instanceSlug}/entitlements/exceptions/new`,
  });

  return (
    <CreateExceptionDialog
      onClose={() => {
        dialog.leave({
          to: '/customers/instances/$instanceSlug/entitlements',
          params: { instanceSlug },
        });
      }}
    />
  );
}
