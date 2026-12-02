import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import { Button } from '@/components/ui/button';
import {
  StackedFormDialogFooter,
  StackedFormDialogPanel,
} from '@/functionals/stacked-form-dialog';
import { createFormSubmitHandler } from '@/hooks/form';
import type { useFeatureForm } from '../../hooks/use-feature-form';
import { useFeatureTagSuggestions } from '../../hooks/use-feature-tag-suggestions';
import { FeatureFormFields } from './feature-form-fields';
import { FeatureRefusalAlert } from './feature-refusal-alert';

type FeatureFormProps = ReturnType<typeof useFeatureForm> & {
  /** The Feature to change; without one the form creates a new one. */
  feature?: Feature;
  onCancel: () => void;
};

/**
 * The form of a Feature, in the dialog that holds it and its state (`useFeatureForm`, which
 * the dialog reads to turn away a close while the write is out): the buttons are in the
 * footer of the dialog, which is outside the `<form>`, so the submit button names it. A
 * refusal that is about no field is drawn at the foot of the fields, above the buttons.
 * Cancel is inert while the write is out.
 */
export function FeatureForm({
  feature,
  form,
  onCancel,
  pending,
  refusal,
}: FeatureFormProps) {
  const { t } = useTranslation();
  const formId = useId();
  const suggestions = useFeatureTagSuggestions();

  return (
    <form id={formId} onSubmit={createFormSubmitHandler(form.handleSubmit)}>
      <form.AppForm>
        <StackedFormDialogFooter>
          <Button
            disabled={pending}
            onClick={onCancel}
            type="button"
            variant="outline"
          >
            {t('Common.cancel')}
          </Button>
          <form.SubmitButton
            disabled={pending}
            form={formId}
            needsInputHint={t('Pages.Features.Mutation.Form.invalidHint')}
            label={
              feature
                ? t('Pages.Features.Mutation.Form.updateButton')
                : t('Pages.Features.Mutation.Form.createButton')
            }
          />
        </StackedFormDialogFooter>
        <StackedFormDialogPanel>
          <div className="space-y-6">
            <FeatureFormFields
              form={form}
              isEditing={feature !== undefined}
              suggestions={suggestions}
            />
            {refusal ? <FeatureRefusalAlert messageKey={refusal} /> : null}
          </div>
        </StackedFormDialogPanel>
      </form.AppForm>
    </form>
  );
}
