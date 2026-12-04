import { z } from 'zod';
import {
  configEditorError,
  numberEditorErrors,
} from '../utils/license-matrix-edit.utils';

// The editors of a matrix cell hold what is typed, as text: the value they
// stand for is built by `parseNumberEditor` and `parseConfigEditor`, and the
// grant's write is built from that value by the save. The rules live in those
// parsers, the License page's own, which these schemas only report field by
// field. Form state the contract does not describe, hence plain objects.

export const matrixNumberEditorSchema = z
  .object({
    enforcement: z.enum(['hard', 'soft']),
    limit: z.string(),
    mode: z.enum(['limit', 'notIncluded', 'unlimited']),
    overagePercent: z.string(),
  })
  .superRefine((values, context) => {
    for (const [field, message] of Object.entries(numberEditorErrors(values))) {
      context.addIssue({ code: 'custom', message, path: [field] });
    }
  });

export const matrixConfigEditorSchema = z
  .object({
    mode: z.enum(['config', 'notIncluded']),
    text: z.string(),
  })
  .superRefine((values, context) => {
    const message = configEditorError(values);
    if (message) context.addIssue({ code: 'custom', message, path: ['text'] });
  });
