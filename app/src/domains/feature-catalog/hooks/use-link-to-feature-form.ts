import { type AnyFormApi, useStore } from '@tanstack/react-form';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { placeRefusalOnFields, type RefusalFields } from '@/domains/billing';
import { useAppForm } from '@/hooks/form';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { getApiErrorMessage } from '@/lib/errors';
import { refusalSaying } from '../logic/feature-link-refusals';
import { linkToFeatureFormOpts } from '../logic/link-to-feature-form-options';
import {
  initialLinkToFeatureValues,
  linkToFeatureSchema,
  type LinkToFeatureValues,
} from '../logic/link-to-feature.schema';
import { isOutdatedLinkRefusal } from '../logic/outdated-link-refusal';
import { useLinkRefusalSentence } from './use-link-refusal-sentence';

// The field each refusal is about: a Feature that is gone on the Feature, a role the API does not
// know on the role. What is left, a flag another Feature serves, a flag, an entitlement or a
// Release that is gone, a combined entitlement, which no choice made here can change, is shown
// above the buttons.
const REFUSAL_FIELDS = {
  byCode: {
    'LinkFeatureToEntitlement.NotFound': 'featureSlug',
    'LinkFeatureToFlag.InvalidRole': 'role',
    'LinkFeatureToFlag.NotFound': 'featureSlug',
    'LinkFeatureToRelease.NotFound': 'featureSlug',
  },
} as const satisfies RefusalFields;

type UseLinkToFeatureFormOptions = {
  /** The flag being linked, when it is one: a refusal then names the Feature that has it. */
  flagSlug?: string;
  /** Makes the link: it rejects with the refusal of the API. */
  link: (values: LinkToFeatureValues) => Promise<unknown>;
  /** What the toast says once the Feature is linked, by its name. */
  linkedText: (name: string) => string;
  /** What a Feature offered is called, by its slug. */
  nameOf: (featureSlug: string) => string;
  /** Closes the dialog: the link was made. */
  onClose: () => void;
};

/**
 * The form of a link to a Feature from the page of a flag, of an entitlement or of a Release. When the API
 * accepts it the dialog closes and a toast says the Feature is linked. A refusal is said in the
 * console's words and stays in the dialog: on the field it is about, or in `problem`, for the
 * dialog to show. A refusal that comes after the dialog is gone is a toast, and one about a
 * choice that was changed before it came is dropped. The form sends once, however many times it
 * is submitted before the answer.
 */
export function useLinkToFeatureForm({
  flagSlug,
  link,
  linkedText,
  nameOf,
  onClose,
}: UseLinkToFeatureFormOptions) {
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
      await link(values);
      toast.success(linkedText(name));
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

  return { form, problem, submitting };
}
