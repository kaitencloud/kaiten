import { createFileRoute } from '@tanstack/react-router';
import {
  EndExceptionDialog,
  requireExceptionAccess,
} from '@/features/instances';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute(
  '/customers/instances/$instanceSlug/entitlements/exceptions/$exceptionId/revoke',
)({
  beforeLoad: ({ context: { queryClient }, params }) =>
    requireExceptionAccess(
      queryClient,
      params.instanceSlug,
      params.exceptionId,
    ),
  component: EndExceptionRoute,
  pendingComponent: () => null,
});

function EndExceptionRoute() {
  const { instanceSlug, exceptionId } = Route.useParams();
  // The path of this route, built from its params and not the router's current one: the dialog is
  // still drawn while the page the person went back to loads. `Route.fullPath` holds
  // `$instanceSlug` and `$exceptionId`, which no address equals.
  const dialog = useRouteDialog({
    pathname: `/customers/instances/${instanceSlug}/entitlements/exceptions/${exceptionId}/revoke`,
  });

  return (
    <EndExceptionDialog
      exceptionId={exceptionId}
      onClose={() => {
        dialog.leave({
          to: '/customers/instances/$instanceSlug/entitlements',
          params: { instanceSlug },
        });
      }}
    />
  );
}
