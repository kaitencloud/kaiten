import { type AnyFormApi, useStore } from '@tanstack/react-form';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { listEntitlementsQueryKey } from '@/api-client/@tanstack/react-query.gen';
import { getProblemCode, placeRefusalOnFields } from '@/domains/billing';
import {
  refusalSaying,
  useLinkFeatureEntitlement,
  useLinkRefusalSentence,
} from '@/domains/feature-catalog';
import { useAppForm } from '@/hooks/form';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { getApiErrorMessage } from '@/lib/errors';
import {
  featureEntitlementLinkFormOpts,
  featureEntitlementLinkSchema,
  type FeatureEntitlementLinkValues,
  initialFeatureEntitlementLinkValues,
} from '../schemas';
import {
  ENTITLEMENT_LINK_REFUSAL_FIELDS,
  ENTITLEMENT_NOT_FOUND,
} from '../utils/feature-entitlement-link-refusals';
import { isOutdatedLinkRefusal } from '../utils/outdated-link-refusal';

type UseLinkFeatureEntitlementFormOptions = {
  featureSlug: string;
  /** What an entitlement is called in the toast that says it was linked, by its slug. */
  nameOf: (entitlementSlug: string) => string;
  /** Closes the dialog: the link was made. */
  onClose: () => void;
};

/**
 * The form of a link of the Feature to an entitlement. When the API accepts it the dialog closes
 * and a toast says the entitlement is linked. A refusal is said in the console's words and stays
 * in the dialog: one that an entitlement is to blame for (it is gone, or it is combined) on the
 * field, and the form keeps what was chosen. A refusal that no field is to blame for (the Feature gone, an AI credit
 * entitlement while AI is off, a session the API turns down, a failure) is in `problem`, for the
 * dialog to show. A refusal that comes after the dialog is gone is a toast, and one about a choice
 * that was changed before it came is dropped. The form sends once, however many times it is
 * submitted before the answer.
 */
export function useLinkFeatureEntitlementForm({
  featureSlug,
  nameOf,
  onClose,
}: UseLinkFeatureEntitlementFormOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const mutation = useLinkFeatureEntitlement();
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
  const [openedValues] = useState(initialFeatureEntitlementLinkValues);

  async function save(
    values: FeatureEntitlementLinkValues,
    formApi: AnyFormApi,
  ) {
    setProblem(null);
    try {
      await mutation.mutateAsync({
        path: { entitlementSlug: values.entitlementSlug, featureSlug },
      });
      toast.success(
        t('Pages.Features.Detail.Links.Entitlements.Toasts.linked', {
          name: nameOf(values.entitlementSlug),
        }),
      );
      onClose();
    } catch (error) {
      if (getProblemCode(error) === ENTITLEMENT_NOT_FOUND) {
        // The list the field offers still holds the entitlement: read it again.
        void queryClient.invalidateQueries({
          queryKey: listEntitlementsQueryKey(),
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
          ENTITLEMENT_LINK_REFUSAL_FIELDS,
          values,
        ) &&
        !placeRefusalOnFields(formApi, refusal, ENTITLEMENT_LINK_REFUSAL_FIELDS)
      ) {
        setProblem(refusal);
      }
    }
  }

  const send = useSingleFlight(save);
  const form = useAppForm({
    ...featureEntitlementLinkFormOpts,
    defaultValues: openedValues,
    onSubmit: ({ formApi, value }) => send(value, formApi),
    validators: { onChange: featureEntitlementLinkSchema },
  });

  // The form is submitting from the press of the button, a moment before the request is out.
  const submitting = useStore(form.store, (state) => state.isSubmitting);

  return { form, pending: mutation.isPending || submitting, problem };
}
