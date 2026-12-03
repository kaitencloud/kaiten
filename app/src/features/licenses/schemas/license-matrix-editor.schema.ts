import { z } from 'zod';
import {
  configEditorError,
  noteEditorError,
  numberEditorErrors,
} from '../utils/license-matrix-edit.utils';

// The editors of a matrix cell hold what is typed, as text: the value they
// stand for is built by `parseNumberEditor` and `parseConfigEditor`, and the
// grant's write is built from that value by the save. The rules live in those
// parsers, the License page's own, which these schemas only report field by
// field. Form state the contract does not describe, hence plain objects. The
// note is the cell's note, written as `LicenseEntitlementNoteEntry` by the
// save; its limit counts code points, as the API does, which the generated
// schema's `max` (UTF-16 units) does not.

const reportNote = (note: string, context: z.RefinementCtx) => {
  const message = noteEditorError(note);
  if (message) context.addIssue({ code: 'custom', message, path: ['note'] });
};

export const matrixNumberEditorSchema = z
  .object({
    enforcement: z.enum(['hard', 'soft']),
    limit: z.string(),
    mode: z.enum(['limit', 'notIncluded', 'toDecide', 'unlimited']),
    note: z.string(),
    overagePercent: z.string(),
  })
  .superRefine((values, context) => {
    for (const [field, message] of Object.entries(numberEditorErrors(values))) {
      context.addIssue({ code: 'custom', message, path: [field] });
    }
    reportNote(values.note, context);
  });

export const matrixConfigEditorSchema = z
  .object({
    mode: z.enum(['config', 'notIncluded', 'toDecide']),
    note: z.string(),
    text: z.string(),
  })
  .superRefine((values, context) => {
    const message = configEditorError(values);
    if (message) context.addIssue({ code: 'custom', message, path: ['text'] });
    reportNote(values.note, context);
  });

/** A `BOOLEAN` cell's editor: included or not, or to decide, and the note. */
export const matrixBooleanEditorSchema = z
  .object({
    mode: z.enum(['included', 'notIncluded', 'toDecide']),
    note: z.string(),
  })
  .superRefine((values, context) => reportNote(values.note, context));

/** The editor of a cell whose note alone can change. */
export const matrixNoteEditorSchema = z
  .object({ note: z.string() })
  .superRefine((values, context) => reportNote(values.note, context));
