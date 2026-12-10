import { useTranslation } from 'react-i18next';
import { createFormSubmitHandler, useAppForm } from '@/hooks/form';
import { matrixBooleanEditorSchema } from '../../schemas/license-matrix-editor.schema';
import { LicenseMatrixChoiceField } from './license-matrix-choice-field';
import type { LicenseMatrixEditorProps } from './license-matrix-editor-props';
import { LicenseMatrixEditorFooter } from './license-matrix-editor-footer';
import { useMatrixNoteFieldProps } from './use-matrix-note-field-props';

type Mode = 'included' | 'notIncluded' | 'toDecide';

const MODES: Mode[] = ['notIncluded', 'included'];

/**
 * The editor of a `BOOLEAN` cell, beside its one-click toggle: included or
 * not, or to decide (no grant, and the cell marked), and the cell's note.
 */
export function LicenseMatrixBooleanEditor({
  canDecide,
  name,
  note,
  onApply,
  onCancel,
  onRevert,
  value,
}: LicenseMatrixEditorProps) {
  const { t } = useTranslation();
  const mode: Mode =
    note.toDecide && canDecide
      ? 'toDecide'
      : value.kind === 'included'
        ? 'included'
        : 'notIncluded';
  const form = useAppForm({
    defaultValues: { mode, note: note.note },
    validators: { onChange: matrixBooleanEditorSchema },
    onSubmit: ({ value: values }) =>
      onApply({
        note: { note: values.note, toDecide: values.mode === 'toDecide' },
        value:
          values.mode === 'included'
            ? { kind: 'included' }
            : { kind: 'notIncluded' },
      }),
  });
  const modeLabel = {
    included: t('Pages.Licenses.Matrix.Cell.included'),
    notIncluded: t('Pages.Licenses.Matrix.Cell.notIncluded'),
    toDecide: t('Pages.Licenses.Matrix.Cell.toDecide'),
  } satisfies Record<Mode, string>;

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
        {renderNote()}
        <LicenseMatrixEditorFooter onCancel={onCancel} onRevert={onRevert}>
          <form.SubmitButton label={t('Common.apply')} size="sm" />
        </LicenseMatrixEditorFooter>
      </form.AppForm>
    </form>
  );
}
