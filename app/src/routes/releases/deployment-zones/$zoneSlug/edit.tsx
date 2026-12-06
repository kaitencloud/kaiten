import { createFileRoute, notFound } from '@tanstack/react-router';
import {
  DeploymentZoneFormDialog,
  deploymentZonesQueryOptions,
} from '@/features/deployment-zones';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute(
  '/releases/deployment-zones/$zoneSlug/edit',
)({
  component: EditDeploymentZoneDialog,
  pendingComponent: () => null,
  beforeLoad: async ({ context, params: { zoneSlug } }) => {
    const zones = await context.queryClient.ensureQueryData(
      deploymentZonesQueryOptions,
    );
    const zone = zones?.items.find((z) => z.slug === zoneSlug);

    if (!zone) {
      throw notFound();
    }

    return {
      deploymentZone: zone,
      getTitle: () => zone.name,
    };
  },
});

function EditDeploymentZoneDialog() {
  const { zoneSlug } = Route.useParams();
  const { deploymentZone } = Route.useRouteContext();
  // The address of this dialog, built from the params as the router gives them: the path of the
  // route holds `$zoneSlug`, which no address equals, and the router's current pathname follows
  // the person while the page they went back to loads.
  const dialog = useRouteDialog({
    pathname: `/releases/deployment-zones/${zoneSlug}/edit`,
  });
  // The dialog is drawn over the list, which is the page beneath it. Opened from the page of the
  // zone, it goes back to that page.
  const backToList = () => {
    dialog.leave({ to: '/releases/deployment-zones' });
  };

  return (
    <DeploymentZoneFormDialog
      deploymentZone={deploymentZone}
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
