import { type AnyFormApi, useStore } from '@tanstack/react-form';
import { toast } from 'sonner';
import type { Feature } from '@/api-client';
import { useAppForm } from '@/hooks/form';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { getApiErrorMessage } from '@/lib/errors';
import {
  createFeatureFormSchema,
  featureFormOpts,
  type FeatureFormValues,
  featureFormValuesToCreateBody,
  initialFeatureFormValues,
} from '../schemas';
import { placeFeatureRefusal } from '../utils/feature-form-refusals';
import { useFeatureFormMutations } from './use-feature-form-mutations';

type UseFeatureFormOptions = {
  /** Called once the API accepted the creation, with the Feature as it answered. */
  onSaved: (feature: Feature) => void;
};

/**
 * The form that creates a Feature. A refusal leaves the form as it was typed, on its field
 * when it is about one and in a toast otherwise. The form sends once, however many times it
 * is submitted before the answer, and is `pending` from the press of the button until the
 * write and the refresh of the lists are done: the dialog that holds the form lets nothing
 * close it meanwhile. A Feature is changed on its page, field by field
 * (`useSaveFeatureFields`).
 */
export function useFeatureForm({ onSaved }: UseFeatureFormOptions) {
  const { createMutation } = useFeatureFormMutations();

  async function save(values: FeatureFormValues, formApi: AnyFormApi) {
    // The body is built before any request: an error while building it is a fault of the
    // console, not a refusal of the API, and is not shown as one.
    const body = featureFormValuesToCreateBody(values);
    try {
      onSaved(await createMutation.mutateAsync({ body }));
    } catch (error) {
      if (placeFeatureRefusal(formApi, error).shown === 'nowhere') {
        toast.error(getApiErrorMessage(error));
      }
    }
  }

  const send = useSingleFlight(save);
  const form = useAppForm({
    ...featureFormOpts,
    defaultValues: initialFeatureFormValues(),
    onSubmit: ({ formApi, value }) => send(value, formApi),
    validators: { onChange: createFeatureFormSchema },
  });
  // The form is submitting from the press of the button, a moment before a request is out. A
  // submit that comes in while another is out ends at once, which says nothing of that request,
  // so the write tells whether one is still out.
  const submitting = useStore(form.store, (state) => state.isSubmitting);
  const pending = submitting || createMutation.isPending;

  return { form, pending };
}
