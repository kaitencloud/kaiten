import { useTranslation } from 'react-i18next';
import { useFieldContext } from '@/components/form/form-context';
import TextareaField from '@/components/form/fields/textarea-field';
import {
  countNoteCharacters,
  MATRIX_NOTE_MAX_LENGTH,
} from '../../utils/license-matrix-notes.utils';

/**
 * The note of a cell, in its editor: a text kept beside the grant, counted as
 * the API counts it (code points, spaces around it left out), so the person
 * sees the limit before the API says it. Rendered inside the form's `note`
 * field.
 */
export function LicenseMatrixNoteField({ name }: { name: string }) {
  const { t } = useTranslation();
  const field = useFieldContext<string>();
  const count = countNoteCharacters(field.state.value.trim());
  const counter = t('Pages.Licenses.Matrix.Editor.noteCounter', {
    count,
    max: MATRIX_NOTE_MAX_LENGTH,
  });

  return (
    <div className="space-y-1.5">
      <TextareaField
        description={counter}
        label={t('Pages.Licenses.Matrix.Editor.note', { name })}
        placeholder={t('Pages.Licenses.Matrix.Editor.notePlaceholder')}
      />
      {/* The refusal takes the place of the description, and the person still
          has to see by how much the note is too long. */}
      {count > MATRIX_NOTE_MAX_LENGTH ? (
        <p className="text-[0.8rem] font-medium text-destructive-subtle-foreground">
          {counter}
        </p>
      ) : null}
    </div>
  );
}
