import { createFileRoute, useNavigate } from '@tanstack/react-router';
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

// `?familySettings=<slug>` opens the dialog the settings of that family are edited
// in, over the list, as `?mode=configure` opens the edit dialog of a version.
// `?view=matrix` and the fields beside it are the matrix's (see
// `licensesPageSearchSchema`). Any other search param is kept, as it is on the
// routes of a version and an instance.
const licensesSearchSchema = licensesPageSearchSchema
  .extend({
    familySettings: z.string().optional(),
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

  const closeFamilySettings = () => {
    void navigate({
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
        />
      ) : null}
    </>
  );
}
