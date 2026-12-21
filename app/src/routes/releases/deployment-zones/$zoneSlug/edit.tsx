import { createFileRoute, redirect } from '@tanstack/react-router';

// An old link to edit a deployment zone: its fields are edited in place on its
// page, which this leads to.
export const buildDeploymentZoneEditRedirect = (zoneSlug: string) => ({
  to: '/releases/deployment-zones/$zoneSlug' as const,
  params: { zoneSlug },
  replace: true,
});

export const Route = createFileRoute(
  '/releases/deployment-zones/$zoneSlug/edit',
)({
  beforeLoad: ({ params: { zoneSlug } }) => {
    throw redirect(buildDeploymentZoneEditRedirect(zoneSlug));
  },
});
