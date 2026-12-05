import { createFileRoute } from '@tanstack/react-router';
import { ComponentFormDialog } from '@/domains/release-management';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute('/releases/components/new/')({
  component: NewComponentDialog,
  pendingComponent: () => null,
});

function NewComponentDialog() {
  // The path of this route, not the router's current one: the dialog is still drawn while the page
  // the person went back to loads, and it must not take that page for its own address.
  const dialog = useRouteDialog({ pathname: Route.fullPath });
  // The list is the page beneath the dialog, and a creation returns to it.
  const backToList = () => {
    dialog.leave({ to: '/releases/components' });
  };

  // The dialog reports a save to `onSuccess` and then closes itself through `onOpenChange`: the
  // close is the only one that leaves.
  return (
    <ComponentFormDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          backToList();
        }
      }}
    />
  );
}
