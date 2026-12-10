import { createFileRoute, Outlet } from '@tanstack/react-router';
import { Suspense } from 'react';
import { releaseManagementOverviewQueryOptions } from '@/domains/release-management';
import { deploymentZonesQueryOptions } from '@/features/deployment-zones';
import {
  ensureInstanceDetailData,
  InstanceDetailLayout,
  InstanceDetailProvider,
  instanceQueryOptions,
} from '@/features/instances';
import { releasesQueryOptions } from '@/features/releases';

export const Route = createFileRoute('/customers/instances/$instanceSlug')({
  component: InstanceDetailRouteLayout,
  beforeLoad: async ({ context, params: { instanceSlug } }) => {
    const instance = await context.queryClient.ensureQueryData(
      instanceQueryOptions(instanceSlug),
    );
    return { getTitle: () => instance.name };
  },
  loader: ({ context, params: { instanceSlug } }) => {
    return Promise.all([
      ensureInstanceDetailData(context.queryClient, instanceSlug),
      context.queryClient.ensureQueryData(deploymentZonesQueryOptions),
      context.queryClient.ensureQueryData(
        releaseManagementOverviewQueryOptions,
      ),
      context.queryClient.ensureQueryData(releasesQueryOptions),
    ]);
  },
});

// The fields of the instance are edited in place on its Overview: the page has
// no edit mode, and the creation form is only ever a creation.
function InstanceDetailRouteLayout() {
  const { instanceSlug } = Route.useParams();

  return (
    <InstanceDetailProvider instanceId={instanceSlug}>
      <InstanceDetailLayout instanceId={instanceSlug}>
        <Suspense fallback={null}>
          <Outlet />
        </Suspense>
      </InstanceDetailLayout>
    </InstanceDetailProvider>
  );
}
