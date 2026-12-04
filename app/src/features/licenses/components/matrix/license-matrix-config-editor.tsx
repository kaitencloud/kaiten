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
import type { LicenseMatrixEditorProps } from './license-matrix-editor-props';
import { LicenseMatrixEditorFooter } from './license-matrix-editor-footer';
import { useMatrixNoteFieldProps } from './use-matrix-note-field-props';

type Mode = ConfigEditorValues['mode'];

const MODES: Mode[] = ['notIncluded', 'config'];

/**
 * The editor of a `CONFIG` cell: not included, a JSON object, written in the
 * form's JSON field, or to decide, and the cell's note. Text that is not a
 * JSON object is refused here.
 */
export function LicenseMatrixConfigEditor({
  canDecide,
  name,
  note,
  onApply,
  onCancel,
  onRevert,
  value,
}: LicenseMatrixEditorProps) {
  const { t } = useTranslation();
  const form = useAppForm({
    defaultValues: {
      ...configEditorValues(value),
      ...(note.toDecide && canDecide ? { mode: 'toDecide' as const } : {}),
      note: note.note,
    },
    validators: { onChange: matrixConfigEditorSchema },
    onSubmit: ({ value: values }) => {
      const next = parseConfigEditor(values);
      if (next) {
        onApply({
          note: { note: values.note, toDecide: values.mode === 'toDecide' },
          value: next,
        });
      }
    },
  });
  const mode = useStore(form.store, (state) => state.values.mode);
  const modeLabel = {
    config: t('Pages.Licenses.Matrix.Editor.configMode'),
    notIncluded: t('Pages.Licenses.Matrix.Cell.notIncluded'),
    toDecide: t('Pages.Licenses.Matrix.Cell.toDecide'),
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

  const noteField = useMatrixNoteFieldProps(name);

  function renderNote() {
    return (
      <form.AppField name="note">
        {(field) => <field.CountedTextAreaField {...noteField} />}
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
              items={canDecide ? [...MODES, 'toDecide'] : MODES}
              labels={modeLabel}
              onChange={field.handleChange}
              value={field.state.value}
            />
          )}
        </form.Field>
        {renderText()}
        {renderNote()}
        <LicenseMatrixEditorFooter onCancel={onCancel} onRevert={onRevert}>
          <form.SubmitButton label={t('Common.apply')} size="sm" />
        </LicenseMatrixEditorFooter>
      </form.AppForm>
    </form>
  );
}
