import { createFileRoute } from '@tanstack/react-router';
import {
  FeatureFormDialog,
  FeaturesPageContent,
  featuresQueryOptions,
} from '@/features/feature-catalog';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute('/catalog/features/new/')({
  component: NewFeatureRoute,
  pendingComponent: () => null,
  // The list under the dialog is read before it opens, so that it is drawn at once.
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(featuresQueryOptions),
});

function NewFeatureRoute() {
  const dialog = useRouteDialog({ pathname: Route.fullPath });

  return (
    <FeaturesPageContent>
      <FeatureFormDialog
        open
        // The list is the page beneath the dialog.
        onOpenChange={(open) => {
          if (!open) {
            dialog.leave({ to: '/catalog/features' });
          }
        }}
        // A creation lands on the page of the Feature, which says where it stands and what it
        // recorded, in the place of the dialog's entry.
        onSuccess={(feature) =>
          dialog.replaceWith({
            params: { featureSlug: feature.slug },
            to: '/catalog/features/$featureSlug',
          })
        }
      />
    </FeaturesPageContent>
  );
}
