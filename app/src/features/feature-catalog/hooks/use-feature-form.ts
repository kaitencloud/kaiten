import { type AnyFormApi, useStore } from '@tanstack/react-form';
import { useState } from 'react';
import { toast } from 'sonner';
import type { Feature } from '@/api-client';
import { useAppForm } from '@/hooks/form';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { getApiErrorMessage } from '@/lib/errors';
import {
  createFeatureFormSchema,
  featureFormOpts,
  featureFormSchema,
  type FeatureFormValues,
  featureFormValuesToCreateBody,
  featureFormValuesToUpdateBody,
  featureToFormValues,
  initialFeatureFormValues,
} from '../schemas';
import { placeFeatureRefusal } from '../utils/feature-form-refusals';
import { useFeatureFormMutations } from './use-feature-form-mutations';

type UseFeatureFormOptions = {
  /** The Feature to change; without one the form creates a new one. */
  feature?: Feature;
  /** Called once the API accepted the write, with the Feature as it answered. */
  onSaved: (feature: Feature) => void;
};

/**
 * The form that creates a Feature or changes one. A refusal leaves the form as it was
 * typed, on its field when it is about one, above the buttons when no field of the form
 * can have caused it (`refusal`, the key of its sentence), and in a toast otherwise. The
 * form sends once, however many times it is submitted before the answer, and is `pending`
 * from the press of the button until the write and the refresh of what shows the Feature are
 * done: the dialog that holds the form lets nothing close it meanwhile.
 *
 * A change is a full replace, so what the form says is told against what it opened with,
 * and only the difference goes on top of the Feature as the API holds it now
 * (`saveFeatureOnFresh`).
 */
export function useFeatureForm({ feature, onSaved }: UseFeatureFormOptions) {
  const { createMutation, updateMutation } = useFeatureFormMutations();
  const [refusal, setRefusal] = useState<string | null>(null);
  // What the form opened with, kept as it was: the change is told against it.
  const [openedValues] = useState(() =>
    feature ? featureToFormValues(feature) : initialFeatureFormValues(),
  );

  // The write the form makes, with its body built before any request: an error while building
  // it is a fault of the console, not a refusal of the API, and is not shown as one.
  function writeFor(values: FeatureFormValues) {
    if (feature) {
      const variables = {
        edited: featureFormValuesToUpdateBody(values),
        featureSlug: feature.slug,
        opened: featureFormValuesToUpdateBody(openedValues),
      };

      return () => updateMutation.mutateAsync(variables);
    }
    const variables = { body: featureFormValuesToCreateBody(values) };

    return () => createMutation.mutateAsync(variables);
  }

  async function save(values: FeatureFormValues, formApi: AnyFormApi) {
    setRefusal(null);
    const write = writeFor(values);
    try {
      onSaved(await write());
    } catch (error) {
      const placed = placeFeatureRefusal(formApi, error);
      if (placed.shown === 'alert') {
        setRefusal(placed.messageKey);
      } else if (placed.shown === 'nowhere') {
        toast.error(getApiErrorMessage(error));
      }
    }
  }

  const send = useSingleFlight(save);
  const form = useAppForm({
    ...featureFormOpts,
    defaultValues: openedValues,
    onSubmit: ({ formApi, value }) => send(value, formApi),
    validators: {
      onChange: feature ? featureFormSchema : createFeatureFormSchema,
    },
  });
  // The form is submitting from the press of the button, a moment before a request is out. A
  // submit that comes in while another is out ends at once, which says nothing of that request,
  // so the writes tell whether one is still out.
  const submitting = useStore(form.store, (state) => state.isSubmitting);
  const pending =
    submitting || createMutation.isPending || updateMutation.isPending;

  return { form, pending, refusal };
}
