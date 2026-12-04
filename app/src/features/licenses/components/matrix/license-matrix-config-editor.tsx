import { useStore } from '@tanstack/react-form';
import { useTranslation } from 'react-i18next';
import { createFormSubmitHandler, useAppForm } from '@/hooks/form';
import { matrixConfigEditorSchema } from '../../schemas/license-matrix-editor.schema';
import {
  type ConfigEditorValues,
  configEditorValues,
  parseConfigEditor,
} from '../../utils/license-matrix-edit.utils';
import { LicenseMatrixChoiceField } from './license-matrix-choice-field';
import { LicenseMatrixEditorFooter } from './license-matrix-editor-footer';
import type { LicenseMatrixEditorProps } from './license-matrix-number-editor';

type Mode = ConfigEditorValues['mode'];

const MODES: Mode[] = ['notIncluded', 'config'];

/**
 * The editor of a `CONFIG` cell: not included, or a JSON object, written in
 * the form's JSON field. Text that is not a JSON object is refused here.
 */
export function LicenseMatrixConfigEditor({
  name,
  onApply,
  onCancel,
  onRevert,
  value,
}: LicenseMatrixEditorProps) {
  const { t } = useTranslation();
  const form = useAppForm({
    defaultValues: configEditorValues(value),
    validators: { onChange: matrixConfigEditorSchema },
    onSubmit: ({ value: values }) => {
      const next = parseConfigEditor(values);
      if (next) onApply(next);
    },
  });
  const mode = useStore(form.store, (state) => state.values.mode);
  const modeLabel = {
    config: t('Pages.Licenses.Matrix.Editor.configMode'),
    notIncluded: t('Pages.Licenses.Matrix.Cell.notIncluded'),
  } satisfies Record<Mode, string>;

  function renderText() {
    if (mode !== 'config') return null;

    return (
      <form.AppField name="text">
        {(field) => (
          <field.JsonField
            height="12rem"
            label={t('Pages.Licenses.Matrix.Editor.config', { name })}
          />
        )}
      </form.AppField>
    );
  }

  return (
    <form
      aria-label={t('Pages.Licenses.Matrix.Editor.title', { name })}
      className="flex flex-col gap-3"
      onSubmit={createFormSubmitHandler(form.handleSubmit)}
    >
      <form.AppForm>
        <form.Field name="mode">
          {(field) => (
            <LicenseMatrixChoiceField
              ariaLabel={t('Pages.Licenses.Matrix.Editor.mode', { name })}
              items={MODES}
              labels={modeLabel}
              onChange={field.handleChange}
              value={field.state.value}
            />
          )}
        </form.Field>
        {renderText()}
        <LicenseMatrixEditorFooter onCancel={onCancel} onRevert={onRevert}>
          <form.SubmitButton label={t('Common.apply')} size="sm" />
        </LicenseMatrixEditorFooter>
      </form.AppForm>
    </form>
  );
}
