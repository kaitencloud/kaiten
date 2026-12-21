import { type AnyFormApi, useStore } from '@tanstack/react-form';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getFeatureFlagsQueryKey } from '@/api-client/@tanstack/react-query.gen';
import { getProblemCode } from '@/domains/billing';
import { roleBodyOf, useLinkFeatureFlag } from '@/domains/feature-catalog';
import { useAppForm } from '@/hooks/form';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { getApiErrorMessage } from '@/lib/errors';
import {
  featureFlagLinkFormOpts,
  featureFlagLinkSchema,
  type FeatureFlagLinkValues,
  initialFeatureFlagLinkValues,
} from '../schemas';
import {
  FLAG_NOT_FOUND,
  placeFlagLinkRefusal,
} from '../utils/feature-flag-link-refusals';

type UseLinkFeatureFlagFormOptions = {
  featureSlug: string;
  /** What a flag is called in the toast that says it was linked, by its slug. */
  nameOf: (flagSlug: string) => string;
  /** Closes the dialog: the link was made. */
  onClose: () => void;
};

/**
 * The form of a link of the Feature to a flag. When the API accepts it the dialog closes and a
 * toast says the flag is linked. A refusal stays in the dialog, on the field it is about: the
 * flag another Feature serves is shown in the API's words, which name that Feature, and the form
 * keeps what was chosen. A refusal that no field is to blame for (the Feature gone, a session
 * the API turns down, a failure) is in `problem`, for the dialog to show. A refusal that comes
 * after the dialog is gone is a toast. The form sends once, however many times it is submitted
 * before the answer.
 */
export function useLinkFeatureFlagForm({
  featureSlug,
  nameOf,
  onClose,
}: UseLinkFeatureFlagFormOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const mutation = useLinkFeatureFlag();
  const [problem, setProblem] = useState<unknown>(null);
  // The back button can take the dialog away while the request is out.
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;

    return () => {
      gone.current = true;
    };
  }, []);
  const [openedValues] = useState(initialFeatureFlagLinkValues);

  async function save(values: FeatureFlagLinkValues, formApi: AnyFormApi) {
    setProblem(null);
    try {
      await mutation.mutateAsync({
        body: roleBodyOf(values.role),
        path: { featureFlagSlug: values.flagSlug, featureSlug },
      });
      toast.success(
        t('Pages.Features.Detail.Links.Flags.Toasts.linked', {
          name: nameOf(values.flagSlug),
        }),
      );
      onClose();
    } catch (error) {
      if (getProblemCode(error) === FLAG_NOT_FOUND) {
        // The list the field offers still holds the flag: read it again.
        void queryClient.invalidateQueries({
          queryKey: getFeatureFlagsQueryKey(),
        });
      }
      // With the dialog gone there is nowhere to show the refusal but a toast.
      if (gone.current) {
        toast.error(getApiErrorMessage(error));
      } else if (!placeFlagLinkRefusal(formApi, error)) {
        setProblem(error);
      }
    }
  }

  const send = useSingleFlight(save);
  const form = useAppForm({
    ...featureFlagLinkFormOpts,
    defaultValues: openedValues,
    onSubmit: ({ formApi, value }) => send(value, formApi),
    validators: { onChange: featureFlagLinkSchema },
  });

  // The form is submitting from the press of the button, a moment before the request is out.
  const submitting = useStore(form.store, (state) => state.isSubmitting);

  return { form, pending: mutation.isPending || submitting, problem };
}
