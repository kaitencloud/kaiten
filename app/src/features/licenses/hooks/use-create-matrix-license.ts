import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getApiErrorMessage } from '@/lib/errors';
import {
  entitlementsQueryOptions,
  invalidateLicenseQueries,
  licenseEntitlementsQueryOptions,
  licenseFamiliesQueryOptions,
} from '../queries';
import {
  type MatrixNewLicenseValues,
  matrixNewLicenseBody,
  START_EMPTY,
} from '../schemas/license-matrix-new-license.schema';
import { resolveLicenseEntitlements } from '../utils/license-entitlements.utils';
import { useLicenseSave } from './use-license-save';

/**
 * Adds a licence from the matrix: a new family, created as a draft, empty or
 * with the grants of a version shown, by the path the create form takes
 * (`createLicenseWithGrants`). Opening a family counts against the
 * organisation's `licenses` allowance: the API's refusal is shown as the
 * create form shows it, in a toast, and nothing is created. `onCreated` gets
 * the key the matrix names the new family by.
 */
export function useCreateMatrixLicense(onCreated: (familyKey: string) => void) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: entitlementList } = useSuspenseQuery(entitlementsQueryOptions);
  const entitlements = entitlementList?.items ?? [];
  const { createLicenseWithGrants } = useLicenseSave(entitlements);

  return useMutation({
    mutationFn: async (values: MatrixNewLicenseValues) => {
      const grants =
        values.from === START_EMPTY
          ? []
          : ((
              await queryClient.fetchQuery({
                ...licenseEntitlementsQueryOptions(values.from),
                staleTime: 0,
              })
            )?.items ?? []);

      return createLicenseWithGrants({
        body: matrixNewLicenseBody(values),
        draftEntitlements: resolveLicenseEntitlements(grants, entitlements),
      });
    },
    onError: (error) => toast.error(getApiErrorMessage(error, t)),
    onSuccess: async ({ error, license }) => {
      await invalidateLicenseQueries(queryClient);
      const families = queryClient.getQueryData(
        licenseFamiliesQueryOptions.queryKey,
      );
      const family = families?.items.find(
        (item) => item.id === license.familyId,
      );
      onCreated(family?.slug ?? license.familyId ?? '');
      // The licence exists but a grant failed: it stays the draft it was made.
      if (error) {
        toast.error(
          t('Pages.Licenses.Mutation.Form.Errors.savedAsDraft', {
            reason: getApiErrorMessage(error, t),
          }),
        );
        return;
      }
      toast.success(
        t('Pages.Licenses.Matrix.NewLicense.created', { name: license.name }),
      );
    },
  });
}
