import { createFileRoute } from '@tanstack/react-router';
import type { Instance } from '@/api-client';
import { InstanceFormDialog, InstancesPageContent } from '@/features/instances';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute('/customers/instances/new/')({
  component: NewInstanceRoute,
  pendingComponent: () => null,
});

function NewInstanceRoute() {
  // The path of this route, not the router's current one: the dialog is still drawn while the page
  // the person went back to loads, and it must not take that page for its own address.
  const dialog = useRouteDialog({ pathname: Route.fullPath });
  // The list is the page beneath the dialog.
  const backToList = () => {
    dialog.leave({ to: '/customers/instances' });
  };
  // Land on what was just created, in the place of the dialog's entry: the next step is
  // almost always to deploy to it or to check it, not to look for it in the list.
  const openCreatedInstance = (instance: Instance) => {
    if (!instance.slug) {
      backToList();
      return;
    }

    dialog.replaceWith({
      to: '/customers/instances/$instanceSlug',
      params: { instanceSlug: instance.slug },
    });
  };

  return (
    <InstancesPageContent>
      <InstanceFormDialog
        open
        onSuccess={openCreatedInstance}
        onOpenChange={(open) => {
          if (!open) {
            backToList();
          }
        }}
      />
    </InstancesPageContent>
  );
}
