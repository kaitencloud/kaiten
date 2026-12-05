import { createFileRoute } from '@tanstack/react-router';
import {
  ServiceAccountCreateDialog,
  ServiceAccountsPageContent,
} from '@/features/service-accounts';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute('/integrations/service-accounts/new/')({
  component: NewServiceAccountRoute,
  pendingComponent: () => null,
});

function NewServiceAccountRoute() {
  // The path of this route, not the router's current one: the dialog is still drawn while the page
  // the person went back to loads, and it must not take that page for its own address.
  const dialog = useRouteDialog({ pathname: Route.fullPath });

  return (
    <ServiceAccountsPageContent>
      <ServiceAccountCreateDialog
        open
        onOpenChange={(open) => {
          if (!open) {
            // The list is the page beneath the dialog. The dialog closes when the form is
            // submitted, before the write answers, and a creation returns to it.
            dialog.leave({ to: '/integrations/service-accounts' });
          }
        }}
      />
    </ServiceAccountsPageContent>
  );
}
