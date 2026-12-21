import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { Addon } from '@/api-client';
import { createAddonMutation } from '@/api-client/@tanstack/react-query.gen';
import { handleBillingProblem, setProblemFieldError } from '@/domains/billing';
import type { FormRecovery } from '@/functionals/form-recovery';
import { useAppForm } from '@/hooks/form';
import { invalidateAddonQueries } from '../queries';
import {
  type AddonFormValues,
  addonFormValuesToCreateBody,
  initialAddonFormValues,
} from '../schemas';
import { addonFormOpts } from '../schemas/addon-form-options';

// The refusals of the API that are about one field of the form, by their code: the
// API names the field in prose, in `detail`, and does not locate it. Each is shown
// on its field, which is where the person is looking.
const FIELD_BY_CODE: Record<
  string,
  'increaseBilling' | 'maxQuantity' | 'slug'
> = {
  'CreateAddon.InvalidIncreaseBilling': 'increaseBilling',
  'CreateAddon.InvalidMaxQuantity': 'maxQuantity',
  'CreateAddon.InvalidSlug': 'slug',
  'CreateAddon.SlugConflict': 'slug',
};

type UseAddonFormOptions = {
  /** The version a new one starts from in name and pricing: the head of its family. */
  base?: Pick<Addon, 'name' | 'pricingType'>;
  /** The family a new version joins; a new family when left out. */
  familySlug?: string;
  /** Called once the API accepted the version, with what it answered. */
  onSaved: (saved: Addon) => void;
  /**
   * The recovery of a creation: the form starts from its values, and the creation is
   * sent through it, so that an accepted one is never offered again.
   */
  recovery?: FormRecovery<AddonFormValues>;
};

/**
 * The form of a new add-on version, a new family or the next version of one, and the
 * request it sends. A billing write is never optimistic: the page shows the version
 * once the API has accepted it, and a refusal leaves the form as it was typed, on its
 * field when it is about one and above the buttons otherwise.
 *
 * How a mid-period increase of the family's add-ons is billed is the family's: a new
 * family is created with it. An existing version is edited in place on its page
 * (`useSaveAddonFields`), never through this form.
 */
export function useAddonForm({
  base,
  familySlug,
  onSaved,
  recovery,
}: UseAddonFormOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [failure, setFailure] = useState<unknown>(null);
  const create = useMutation({
    ...createAddonMutation(),
    onSuccess: async () => {
      await invalidateAddonQueries(queryClient);
      toast.success(t('Pages.Addons.Form.Toasts.created'));
    },
  });
  // What the form opened with: the entries a recovery restores, or a new version.
  const [openedValues] = useState(
    () => recovery?.pristine ?? initialAddonFormValues(base),
  );

  const form = useAppForm({
    ...addonFormOpts,
    defaultValues: openedValues,
    onSubmit: async ({ formApi, value }) => {
      setFailure(null);
      try {
        // The body is built before the request: an error while building it is not an
        // answer that never came.
        const body = addonFormValuesToCreateBody(value, { familySlug });
        const request = () => create.mutateAsync({ body });
        onSaved(
          await (recovery
            ? recovery.send(request, {
                created: (created) => ({
                  id: created.slug,
                  label: created.name,
                }),
              })
            : request()),
        );
      } catch (error) {
        const problem = handleBillingProblem(error);
        const field = FIELD_BY_CODE[problem.code ?? ''];
        if (field && problem.detail) {
          setProblemFieldError(formApi, field, problem.detail);

          return;
        }
        setFailure(error);
      }
    },
  });

  return { failure, form };
}
