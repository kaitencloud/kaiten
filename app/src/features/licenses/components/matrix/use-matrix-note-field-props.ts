import { useTranslation } from 'react-i18next';
import {
  countNoteCharacters,
  MATRIX_NOTE_MAX_LENGTH,
} from '../../utils/license-matrix-notes.utils';

/** The text of a note as the API counts it: code points of the trimmed text. */
const countNote = (text: string) => countNoteCharacters(text.trim());

/**
 * What every matrix editor gives its note field (`field.CountedTextAreaField`):
 * a text kept beside the grant, counted as the API counts it, so the person
 * sees the limit before the API says it.
 */
export function useMatrixNoteFieldProps(name: string) {
  const { t } = useTranslation();

  return {
    countCharacters: countNote,
    counterLabel: (count: number, max: number) =>
      t('Pages.Licenses.Matrix.Editor.noteCounter', { count, max }),
    label: t('Pages.Licenses.Matrix.Editor.note', { name }),
    maxLength: MATRIX_NOTE_MAX_LENGTH,
    placeholder: t('Pages.Licenses.Matrix.Editor.notePlaceholder'),
  };
}
