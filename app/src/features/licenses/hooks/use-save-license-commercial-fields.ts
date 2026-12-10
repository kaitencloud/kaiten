import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { License } from '@/api-client';
import { invalidateLicenseQueries, saveLicenseOnFresh } from '../queries';
import {
  commercialFormValuesToUpdateBody,
  type LicenseCommercialFormValues,
  licenseToCommercialFormValues,
} from '../schemas/license-commercial.schema';

export type SaveLicenseCommercialFields = (
  changes: Partial<LicenseCommercialFormValues>,
) => Promise<void>;

/**
 * Saves commercial terms of a version edited in place on its card. The update
 * restates the version, so it is sent on the version read again: only what
 * `changes` holds is changed, and a default moved to another version or a name
 * changed meanwhile stay as they are. A trial is cleared with `0` and a URL with
 * the empty string, as `commercialFormValuesToUpdateBody` says. A billing write
 * is never optimistic: the card shows the new terms once the API has accepted
 * them. It toasts nothing: the editor that called it says the change was saved,
 * or why it was not.
 */
export function useSaveLicenseCommercialFields(
  license: License,
): SaveLicenseCommercialFields {
  const queryClient = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: saveLicenseOnFresh,
    // The card shows the new terms once the version is read again. A list the
    // session may not read (the instances, say) does not make the saved terms
    // read as refused.
    onSuccess: () =>
      invalidateLicenseQueries(queryClient, license.slug).catch(
        () => undefined,
      ),
  });

  return useCallback(
    async (changes) => {
      const shown = licenseToCommercialFormValues(license);

      await mutateAsync({
        edited: commercialFormValuesToUpdateBody(
          { ...shown, ...changes },
          license,
        ),
        licenseSlug: license.slug ?? license.id,
        opened: commercialFormValuesToUpdateBody(shown, license),
      });
    },
    [license, mutateAsync],
  );
}
