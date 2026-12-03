import type { MatrixEditValue } from '../../utils/license-matrix-edit.utils';
import type { MatrixNote } from '../../utils/license-matrix-notes.utils';

/** What a cell's editor applies: the cell's note, and its value when the editor sets one. */
export type MatrixEditorResult = { note: MatrixNote; value?: MatrixEditValue };

export type LicenseMatrixEditorProps = {
  /**
   * Whether the cell may be marked to decide, a choice beside its values: a
   * cell whose grant may be absent, which a combined entitlement never has.
   */
  canDecide: boolean;
  /** The entitlement's name, which the editor's controls are named after. */
  name: string;
  /** The note the cell shows: the unsaved one when it is changed. */
  note: MatrixNote;
  onApply: (result: MatrixEditorResult) => void;
  onCancel: () => void;
  onRevert?: () => void;
  /** The value the cell shows: the unsaved one when it is changed. */
  value: MatrixEditValue;
};
