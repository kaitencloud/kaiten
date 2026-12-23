import { type AnyFormApi, useStore } from '@tanstack/react-form';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { listReleasesQueryKey } from '@/api-client/@tanstack/react-query.gen';
import { getProblemCode, placeRefusalOnFields } from '@/domains/billing';
import {
  isOutdatedLinkRefusal,
  refusalSaying,
  useLinkFeatureRelease,
  useLinkRefusalSentence,
} from '@/domains/feature-catalog';
import { useAppForm } from '@/hooks/form';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { getApiErrorMessage } from '@/lib/errors';
import {
  featureReleaseLinkFormOpts,
  featureReleaseLinkSchema,
  type FeatureReleaseLinkValues,
  initialFeatureReleaseLinkValues,
} from '../schemas';
import {
  RELEASE_LINK_REFUSAL_FIELDS,
  RELEASE_NOT_FOUND,
} from '../utils/feature-release-link-refusals';

type UseLinkFeatureReleaseFormOptions = {
  featureSlug: string;
  /** Closes the dialog: the link was made. */
  onClose: () => void;
  /** What a Release is called in the toast that says it was linked, by its slug. */
  versionOf: (releaseSlug: string) => string;
};

/**
 * The form of a link of the Feature to a Release. When the API accepts it the dialog closes and a
 * toast says the Release is linked. A refusal is said in the console's words and stays in the
 * dialog: one that the Release is to blame for (it is gone) on the field, with the Releases read
 * again, and the form keeps what was chosen. A refusal that no field is to blame for (the Feature
 * gone, a session the API turns down, a failure) is in `problem`, for the dialog to show. A
 * refusal that comes after the dialog is gone is a toast, and one about a choice that was changed
 * before it came is dropped. The form sends once, however many times it is submitted before the
 * answer.
 */
export function useLinkFeatureReleaseForm({
  featureSlug,
  onClose,
  versionOf,
}: UseLinkFeatureReleaseFormOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const mutation = useLinkFeatureRelease();
  const sentenceOf = useLinkRefusalSentence();
  const [problem, setProblem] = useState<unknown>(null);
  // The back button can take the dialog away while the request is out.
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;

    return () => {
      gone.current = true;
    };
  }, []);
  const [openedValues] = useState(initialFeatureReleaseLinkValues);

  async function save(values: FeatureReleaseLinkValues, formApi: AnyFormApi) {
    setProblem(null);
    try {
      await mutation.mutateAsync({
        path: { featureSlug, releaseSlug: values.releaseSlug },
      });
      toast.success(
        t('Pages.Features.Detail.Links.Releases.Toasts.linked', {
          name: versionOf(values.releaseSlug),
        }),
      );
      onClose();
    } catch (error) {
      if (getProblemCode(error) === RELEASE_NOT_FOUND) {
        // The list the field offers still holds the Release: read it again.
        void queryClient.invalidateQueries({
          queryKey: listReleasesQueryKey(),
        });
      }
      const sentence = await sentenceOf(error);
      const refusal = refusalSaying(error, sentence);
      // With the dialog gone there is nowhere to show the refusal but a toast.
      if (gone.current) {
        toast.error(sentence ?? getApiErrorMessage(error));
      } else if (
        !isOutdatedLinkRefusal(
          formApi,
          error,
          RELEASE_LINK_REFUSAL_FIELDS,
          values,
        ) &&
        !placeRefusalOnFields(formApi, refusal, RELEASE_LINK_REFUSAL_FIELDS)
      ) {
        setProblem(refusal);
      }
    }
  }

  const send = useSingleFlight(save);
  const form = useAppForm({
    ...featureReleaseLinkFormOpts,
    defaultValues: openedValues,
    onSubmit: ({ formApi, value }) => send(value, formApi),
    validators: { onChange: featureReleaseLinkSchema },
  });

  // The form is submitting from the press of the button, a moment before the request is out.
  const submitting = useStore(form.store, (state) => state.isSubmitting);

  return { form, pending: mutation.isPending || submitting, problem };
}
