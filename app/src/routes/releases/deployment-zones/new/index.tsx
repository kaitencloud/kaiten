import { createFileRoute } from '@tanstack/react-router';
import { DeploymentZoneFormDialog } from '@/features/deployment-zones';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute('/releases/deployment-zones/new/')({
  component: NewDeploymentZoneDialog,
  pendingComponent: () => null,
});

function NewDeploymentZoneDialog() {
  // The path of this route, not the router's current one: the dialog is still drawn while the page
  // the person went back to loads, and it must not take that page for its own address.
  const dialog = useRouteDialog({ pathname: Route.fullPath });
  // The list is the page beneath the dialog, and a creation returns to it.
  const backToList = () => {
    dialog.leave({ to: '/releases/deployment-zones' });
  };

  return (
    <DeploymentZoneFormDialog
      open
      onSuccess={backToList}
      onOpenChange={(open) => {
        if (!open) {
          backToList();
        }
      }}
    />
  );
}
