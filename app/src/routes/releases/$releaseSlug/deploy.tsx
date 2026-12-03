import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
  DeployToZoneDialog,
  deploymentZonesQueryOptions,
} from '@/features/deployment-zones';
import { releaseQueryOptions } from '@/features/releases';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute('/releases/$releaseSlug/deploy')({
  component: DeployToZoneDialogRoute,
  pendingComponent: () => null,
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(deploymentZonesQueryOptions),
});

function DeployToZoneDialogRoute() {
  const { releaseSlug } = Route.useParams();
  const { data: release } = useSuspenseQuery(releaseQueryOptions(releaseSlug));
  const { data: zones } = useSuspenseQuery(deploymentZonesQueryOptions);
  // The address of this dialog, built from the params as the router gives them: the path of the
  // route holds `$releaseSlug`, which no address equals, and the router's current pathname follows
  // the person while the page they went back to loads.
  const dialog = useRouteDialog({
    pathname: `/releases/${releaseSlug}/deploy`,
  });
  // The release is the page beneath the dialog, and a deploy opened from one of its tabs goes back
  // to that tab.
  const backToRelease = () => {
    dialog.leave({ to: '/releases/$releaseSlug', params: { releaseSlug } });
  };

  return (
    <DeployToZoneDialog
      release={release}
      deploymentZones={zones?.items ?? []}
      open
      onOpenChange={(open) => {
        if (!open) {
          backToRelease();
        }
      }}
    />
  );
}
