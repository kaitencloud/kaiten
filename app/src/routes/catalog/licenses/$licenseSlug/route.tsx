import { useSuspenseQuery } from '@tanstack/react-query';
import {
  createFileRoute,
  Outlet,
  useRouterState,
} from '@tanstack/react-router';
import { Suspense } from 'react';
import { z } from 'zod';
import {
  LicenseCommercialDialog,
  LicenseDetailPage,
  licenseQueryOptions,
} from '@/features/licenses';
import { useRouteDialog } from '@/hooks/use-route-dialog';

// `?mode=configure` opens the dialog the commercial fields are edited in, as it
// opens the edit dialog of the other detail pages. `?copyFrom=<version>` is left
// by a copy of that version's prices that stopped halfway: the tabs of the
// version carry it, so that it is found again on the Prices tab. The search
// stays open: a tab of the version has search of its own.
const licenseDetailSearchSchema = z
  .object({
    copyFrom: z.string().optional(),
    mode: z.enum(['configure']).optional(),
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
  const { copyFrom, mode } = Route.useSearch();
  const { data: license } = useSuspenseQuery(licenseQueryOptions(licenseSlug));

  // The dialog stands over any tab of the version, so it is told the path it is on, and the page
  // beneath it is that path without `mode`, never the root of the version.
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const dialog = useRouteDialog({ pathname, search: { mode: 'configure' } });
  const closeConfigure = () => {
    dialog.leave({
      search: (previous) => ({ ...previous, mode: undefined }),
      to: '.',
    });
  };

  return (
    <LicenseDetailPage
      copyFrom={copyFrom}
      license={license}
      licenseSlug={licenseSlug}
    >
      {mode === 'configure' ? (
        <LicenseCommercialDialog license={license} onClose={closeConfigure} />
      ) : null}
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    </LicenseDetailPage>
  );
}
