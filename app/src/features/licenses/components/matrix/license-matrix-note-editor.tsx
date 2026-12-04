import { useTranslation } from 'react-i18next';
import { createFormSubmitHandler, useAppForm } from '@/hooks/form';
import { matrixNoteEditorSchema } from '../../schemas/license-matrix-editor.schema';
import type { LicenseMatrixEditorProps } from './license-matrix-editor-props';
import { LicenseMatrixEditorFooter } from './license-matrix-editor-footer';
import { LicenseMatrixNoteField } from './license-matrix-note-field';

/**
 * The editor of a cell whose value is not edited here, but whose note is: a
 * combined entitlement, which no version grants, an archived version, or a
 * published one for a session that may not make a new draft. Its text only:
 * a mark is a draft's, and the cell's value stays as it is.
 */
export function LicenseMatrixNoteEditor({
  name,
  note,
  onApply,
  onCancel,
  onRevert,
}: Pick<
  LicenseMatrixEditorProps,
  'name' | 'note' | 'onApply' | 'onCancel' | 'onRevert'
>) {
  const { t } = useTranslation();
  const form = useAppForm({
    defaultValues: { note: note.note },
    validators: { onChange: matrixNoteEditorSchema },
    onSubmit: ({ value: values }) =>
      onApply({ note: { note: values.note, toDecide: note.toDecide } }),
  });

  function renderNote() {
    return <LicenseMatrixNoteField name={name} />;
  }

  return (
    <form
      aria-label={t('Pages.Licenses.Matrix.Editor.noteTitle', { name })}
      className="flex flex-col gap-3"
      onSubmit={createFormSubmitHandler(form.handleSubmit)}
    >
      <form.AppForm>
        <form.AppField name="note">{renderNote}</form.AppField>
        <LicenseMatrixEditorFooter onCancel={onCancel} onRevert={onRevert}>
          <form.SubmitButton label={t('Common.apply')} size="sm" />
        </LicenseMatrixEditorFooter>
      </form.AppForm>
    </form>
  );
}
