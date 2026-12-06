import { createFileRoute } from '@tanstack/react-router';
import { PublishableKeyFormDialog } from '@/features/publishable-keys';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute('/integrations/publishable-keys/new/')({
  component: NewPublishableKeyRoute,
  pendingComponent: () => null,
});

function NewPublishableKeyRoute() {
  // The path of this route, not the router's current one: the dialog is still drawn while the page
  // the person went back to loads, and it must not take that page for its own address.
  const dialog = useRouteDialog({ pathname: Route.fullPath });

  return (
    <PublishableKeyFormDialog
      onClose={() => {
        // The list under the dialog is the page beneath it, with the search it has.
        dialog.leave({
          search: (previous) => previous,
          to: '/integrations/publishable-keys',
        });
      }}
    />
  );
}
