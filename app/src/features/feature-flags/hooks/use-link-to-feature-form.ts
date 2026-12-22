import { type AnyFormApi, useStore } from '@tanstack/react-form';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { placeRefusalOnFields, type RefusalFields } from '@/domains/billing';
import {
  isOutdatedLinkRefusal,
  refusalSaying,
  roleBodyOf,
  useLinkFeatureFlag,
  useLinkRefusalSentence,
} from '@/domains/feature-catalog';
import { useAppForm } from '@/hooks/form';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { getApiErrorMessage } from '@/lib/errors';
import {
  initialLinkToFeatureValues,
  linkToFeatureSchema,
  type LinkToFeatureValues,
} from '../schemas/link-to-feature.schema';
import { linkToFeatureFormOpts } from '../utils/link-to-feature-form-options';

// The field each refusal is about: a Feature that is gone on the Feature, a role the API does not
// know on the role. What is left, a flag another Feature serves included, which no choice made
// here can change, is shown above the buttons.
const REFUSAL_FIELDS = {
  byCode: {
    'LinkFeatureToFlag.InvalidRole': 'role',
    'LinkFeatureToFlag.NotFound': 'featureSlug',
  },
} as const satisfies RefusalFields;

type UseLinkToFeatureFormOptions = {
  flagSlug: string;
  /** What a Feature offered is called, by its slug. */
  nameOf: (featureSlug: string) => string;
  /** Closes the dialog: the link was made. */
  onClose: () => void;
};

/**
 * The form of a link of the flag to a Feature. When the API accepts it the dialog closes and a
 * toast says the flag is linked. A refusal is said in the console's words and stays in the dialog:
 * on the field it is about, or in `problem`, for the dialog to show. A refusal that comes after
 * the dialog is gone is a toast, and one about a choice that was changed before it came is
 * dropped. The form sends once, however many times it is submitted before the answer.
 */
export function useLinkToFeatureForm({
  flagSlug,
  nameOf,
  onClose,
}: UseLinkToFeatureFormOptions) {
  const { t } = useTranslation();
  const mutation = useLinkFeatureFlag();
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
  const [openedValues] = useState(initialLinkToFeatureValues);

  async function save(values: LinkToFeatureValues, formApi: AnyFormApi) {
    setProblem(null);
    // Read before the write: a refusal reads the list again, which holds no deleted Feature.
    const name = nameOf(values.featureSlug);
    try {
      await mutation.mutateAsync({
        body: roleBodyOf(values.role),
        path: {
          featureFlagSlug: flagSlug,
          featureSlug: values.featureSlug,
        },
      });
      toast.success(
        t('Pages.FeatureFlags.Detail.Overview.feature.Toasts.linked', {
          name,
        }),
      );
      onClose();
    } catch (error) {
      const sentence = await sentenceOf(error, flagSlug, name);
      const refusal = refusalSaying(error, sentence);
      // With the dialog gone there is nowhere to show the refusal but a toast.
      if (gone.current) {
        toast.error(sentence ?? getApiErrorMessage(error));
      } else if (
        !isOutdatedLinkRefusal(formApi, error, REFUSAL_FIELDS, values) &&
        !placeRefusalOnFields(formApi, refusal, REFUSAL_FIELDS)
      ) {
        setProblem(refusal);
      }
    }
  }

  const send = useSingleFlight(save);
  const form = useAppForm({
    ...linkToFeatureFormOpts,
    defaultValues: openedValues,
    onSubmit: ({ formApi, value }) => send(value, formApi),
    validators: { onChange: linkToFeatureSchema },
  });

  // The form is submitting from the press of the button, a moment before the request is out.
  const submitting = useStore(form.store, (state) => state.isSubmitting);

  return { form, pending: mutation.isPending || submitting, problem };
}
