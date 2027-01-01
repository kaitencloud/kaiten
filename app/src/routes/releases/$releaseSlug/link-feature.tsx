import { createFileRoute } from '@tanstack/react-router';
import {
  LinkToFeatureDialog,
  ReleaseDetailOverviewTab,
} from '@/features/releases';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute('/releases/$releaseSlug/link-feature')({
  component: LinkFeatureRoute,
  pendingComponent: () => null,
});

// The page of a release has tabs, so the dialog route draws the Overview again, with the dialog
// over it.
function LinkFeatureRoute() {
  const { releaseSlug } = Route.useParams();
  // The path of this route, built from its param and not the router's current one: the dialog is
  // still drawn while the page the person went back to loads.
  const dialog = useRouteDialog({
    pathname: `/releases/${releaseSlug}/link-feature`,
  });

  return (
    <>
      <ReleaseDetailOverviewTab />
      <LinkToFeatureDialog
        key={releaseSlug}
        onOpenChange={(open) => {
          if (!open) {
            dialog.leave({
              params: { releaseSlug },
              search: (previous) => previous,
              to: '/releases/$releaseSlug',
            });
          }
        }}
        open
        releaseSlug={releaseSlug}
      />
    </>
  );
}
