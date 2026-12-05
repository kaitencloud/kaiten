import {
  createFileRoute,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router';
import { z } from 'zod';
import {
  LicenseFamilySettingsDialog,
  LicensesPageContent,
  licenseFamiliesQueryOptions,
  licensesWithInstancesQueryOptions,
} from '@/features/licenses';
import { useRouteDialog } from '@/hooks/use-route-dialog';

// `?familySettings=<slug>` opens the dialog the settings of that family are edited
// in, over the list, as `?mode=configure` opens the edit dialog of a version. Any
// other search param is kept, as it is on the routes of a version and an instance.
const licensesSearchSchema = z
  .object({
    familySettings: z.string().optional(),
  })
  .loose();

export const Route = createFileRoute('/catalog/licenses/')({
  component: LicensesIndex,
  validateSearch: (search) => licensesSearchSchema.parse(search),
  loader: ({ context }) => {
    return Promise.all([
      context.queryClient.ensureQueryData(licensesWithInstancesQueryOptions),
      context.queryClient.ensureQueryData(licenseFamiliesQueryOptions),
    ]);
  },
});

function LicensesIndex() {
  const navigate = useNavigate();
  const { familySettings } = Route.useSearch();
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
      <LicensesPageContent />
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
