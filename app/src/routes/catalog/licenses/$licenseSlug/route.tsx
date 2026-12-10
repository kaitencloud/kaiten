import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Outlet } from '@tanstack/react-router';
import { Suspense } from 'react';
import { z } from 'zod';
import { LicenseDetailPage, licenseQueryOptions } from '@/features/licenses';

// `?copyFrom=<version>` is left by a copy of that version's prices that stopped
// halfway: the tabs of the version carry it, so that it is found again on the
// Prices tab. The commercial terms are edited in place on the Overview tab, so
// no address opens an edit dialog. The search stays open: a tab of the version
// has search of its own.
const licenseDetailSearchSchema = z
  .object({
    copyFrom: z.string().optional(),
  })
  .loose();

export const Route = createFileRoute('/catalog/licenses/$licenseSlug')({
  component: LicenseDetailRouteLayout,
  validateSearch: (search) => licenseDetailSearchSchema.parse(search),
  beforeLoad: async ({ context, params: { licenseSlug } }) => {
    const license = await context.queryClient.ensureQueryData(
      licenseQueryOptions(licenseSlug),
    );
    return { getTitle: () => license.name };
  },
  loader: ({ context, params: { licenseSlug } }) =>
    context.queryClient.ensureQueryData(licenseQueryOptions(licenseSlug)),
});

// The page of one version, around the tab its child route renders: its
// overview, or, where billing is, its prices. A tab loads its own data, so that
// a tab billing refuses never blanks the page.
function LicenseDetailRouteLayout() {
  const { licenseSlug } = Route.useParams();
  const { copyFrom } = Route.useSearch();
  const { data: license } = useSuspenseQuery(licenseQueryOptions(licenseSlug));

  return (
    <LicenseDetailPage
      copyFrom={copyFrom}
      license={license}
      licenseSlug={licenseSlug}
    >
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    </LicenseDetailPage>
  );
}
