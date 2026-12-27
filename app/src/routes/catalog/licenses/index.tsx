import {
  createFileRoute,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router';
import { z } from 'zod';
import {
  LicenseFamilySettingsDialog,
  LicensesPageContent,
  entitlementsQueryOptions,
  licenseFamiliesQueryOptions,
  licenseMatrixQueryOptions,
  licensesPageSearchSchema,
  licensesWithInstancesQueryOptions,
} from '@/features/licenses';
import { useRouteDialog } from '@/hooks/use-route-dialog';
import { searchValueAsText } from '@/lib/search-param';

// `?familySettings=<slug>` opens the dialog the settings of that family are edited
// in, over the list, wherever it was opened from.
// `?view=matrix` and the fields beside it are the matrix's (see
// `licensesPageSearchSchema`). Any other search param is kept, as it is on the
// routes of a version and an instance.
const licensesSearchSchema = licensesPageSearchSchema
  .extend({
    familySettings: z.preprocess(searchValueAsText, z.string().optional()),
  })
  .loose();

export const Route = createFileRoute('/catalog/licenses/')({
  component: LicensesIndex,
  validateSearch: (search) => licensesSearchSchema.parse(search),
  loaderDeps: ({ search }) => ({ view: search.view }),
  loader: ({ context, deps }) => {
    return Promise.all([
      context.queryClient.ensureQueryData(licensesWithInstancesQueryOptions),
      context.queryClient.ensureQueryData(licenseFamiliesQueryOptions),
      ...(deps.view === 'matrix'
        ? [
            context.queryClient.ensureQueryData(entitlementsQueryOptions),
            context.queryClient.ensureQueryData(licenseMatrixQueryOptions),
          ]
        : []),
    ]);
  },
});

function LicensesIndex() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const { familySettings } = search;
  // The path the dialog stands over is the one the person is on, and the family is as the route's
  // search holds it: an absent parameter never matches.
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const dialog = useRouteDialog({
    pathname,
    search: { familySettings: familySettings ?? '' },
  });

  // The page beneath the dialog is the list without the family it was opened for.
  const closeFamilySettings = () => {
    dialog.leave({
      search: (previous) => ({ ...previous, familySettings: undefined }),
      to: '.',
    });
  };
  // A family that does not exist is dropped by the console, not left by a person: the list takes
  // the place of the address that names it.
  const dropUnknownFamily = () => {
    void navigate({
      replace: true,
      search: (previous) => ({ ...previous, familySettings: undefined }),
      to: '.',
    });
  };

  return (
    <>
      <LicensesPageContent search={search} />
      {familySettings ? (
        <LicenseFamilySettingsDialog
          familySlug={familySettings}
          onClose={closeFamilySettings}
          onFamilyMissing={dropUnknownFamily}
        />
      ) : null}
    </>
  );
}
