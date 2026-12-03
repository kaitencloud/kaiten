import type { Entitlement, License } from '@/api-client';
import { isAiEntitlement } from '@/domains/ai-credits';
import {
  isCombinedEntitlement,
  matrixCellKey,
  type MatrixCellValue,
} from './license-matrix-cells.utils';
import {
  parseOveragePercentInput,
  parseThresholdInput,
} from './license-entitlements.utils';
import {
  countNoteCharacters,
  MATRIX_NOTE_MAX_LENGTH,
} from './license-matrix-notes.utils';

/**
 * What a cell's grant can be set to: anything a grant can read, but the sum of
 * a combined entitlement. "To decide" is no grant: it is the note's mark, and
 * the cell then has no grant.
 */
export type MatrixEditValue = Exclude<
  MatrixCellValue,
  { kind: 'combined' } | { kind: 'toDecide' }
>;

/**
 * Where an edit is written at the save. The matrix never writes on a published
 * version: an edit made in a published column goes to a new draft of its
 * family, one made in a draft column to that draft.
 */
export type MatrixEditDestination = 'newDraft' | 'version';

/** Why a cell has no editor. */
export type MatrixEditRefusal =
  | 'aiUnavailable'
  | 'archived'
  | 'combined'
  | 'noPermission';

/** The editor a cell opens, from the type of its entitlement. */
export type MatrixEditorKind = 'boolean' | 'config' | 'number';

/** Why a cell's note cannot be edited. */
export type MatrixNoteRefusal = 'aiUnavailable' | 'noPermission';

type EditableEntitlement = Pick<Entitlement, 'type' | 'usageSource'>;

const stateOf = (state: License['lifecycleState'] | undefined) =>
  state ?? 'PUBLISHED';

/** Where an edit of a version goes, or nothing for an archived version. */
export function matrixEditDestination(
  lifecycleState: License['lifecycleState'] | undefined,
): MatrixEditDestination | undefined {
  switch (stateOf(lifecycleState)) {
    case 'DRAFT':
      return 'version';
    case 'ARCHIVED':
      return undefined;
    default:
      return 'newDraft';
  }
}

type RefusalInput = {
  /** Whether AI credits are offered: an AI grant cannot be written without them. */
  aiAvailable: boolean;
  entitlement: EditableEntitlement;
  lifecycleState: License['lifecycleState'] | undefined;
  /** `license.createVersion`: an edit of a published column makes a new draft. */
  mayCreateVersion: boolean;
  /** `license.update`. */
  mayUpdate: boolean;
};

/** Why a cell cannot be edited, or nothing when it can. */
export function matrixEditRefusal(
  input: RefusalInput,
): MatrixEditRefusal | undefined {
  if (isCombinedEntitlement(input.entitlement)) return 'combined';
  const destination = matrixEditDestination(input.lifecycleState);
  if (!destination) return 'archived';
  if (
    !input.mayUpdate ||
    (destination === 'newDraft' && !input.mayCreateVersion)
  ) {
    return 'noPermission';
  }
  // The same check as the copy of a version (`assertCopiableGrants`): an AI
  // grant is not written while AI credits are off.
  if (!input.aiAvailable && isAiEntitlement(input.entitlement.type)) {
    return 'aiUnavailable';
  }
  return undefined;
}

/**
 * Why a cell's note cannot be edited, or nothing when it can. A note's text is
 * written on a version in any state, in place, and on a combined entitlement
 * too, with `license.update` alone. The API hides, and refuses, the notes of
 * an AI credit entitlement while AI credits are off.
 */
export function matrixNoteRefusal(
  input: Pick<RefusalInput, 'aiAvailable' | 'entitlement' | 'mayUpdate'>,
): MatrixNoteRefusal | undefined {
  if (!input.mayUpdate) return 'noPermission';
  if (!input.aiAvailable && isAiEntitlement(input.entitlement.type)) {
    return 'aiUnavailable';
  }
  return undefined;
}

export function matrixEditorKind(type: Entitlement['type']): MatrixEditorKind {
  if (type === 'BOOLEAN') return 'boolean';
  if (type === 'CONFIG') return 'config';
  return 'number';
}

/** Whether two values read the same: an edit back to the loaded value is no edit. */
export const sameMatrixValue = (a: MatrixEditValue, b: MatrixEditValue) =>
  matrixCellKey(a) === matrixCellKey(b);

/**
 * A `BOOLEAN` cell, clicked: included becomes not included, which removes the
 * grant ("not included" is one state), and the reverse.
 */
export const toggleBooleanValue = (value: MatrixEditValue): MatrixEditValue =>
  value.kind === 'included' ? { kind: 'notIncluded' } : { kind: 'included' };

/** What the editor of a number shows: every field as typed. */
export type NumberEditorValues = {
  enforcement: 'hard' | 'soft';
  limit: string;
  /** "To decide" is no grant: the cell's note carries the mark. */
  mode: 'limit' | 'notIncluded' | 'toDecide' | 'unlimited';
  overagePercent: string;
};

/** The editor's fields for a value, a limit's included. */
export function numberEditorValues(value: MatrixEditValue): NumberEditorValues {
  const empty: NumberEditorValues = {
    enforcement: 'hard',
    limit: '',
    mode: 'notIncluded',
    overagePercent: '',
  };
  if (value.kind === 'unlimited') return { ...empty, mode: 'unlimited' };
  if (value.kind !== 'limit') return empty;

  return {
    enforcement: value.overagePercent > 0 ? 'soft' : 'hard',
    limit: String(value.limit),
    mode: 'limit',
    overagePercent:
      value.overagePercent > 0 ? String(value.overagePercent) : '',
  };
}

/** The key of the message that refuses a number field, by field. */
export type NumberEditorErrors = Partial<
  Record<'limit' | 'overagePercent', string>
>;

const ERRORS = 'Pages.Licenses.Matrix.Editor.Errors';

/** The key of the message that refuses a note, or nothing: at most 500 characters. */
export const noteEditorError = (text: string) =>
  countNoteCharacters(text.trim()) > MATRIX_NOTE_MAX_LENGTH
    ? `${ERRORS}.noteTooLong`
    : undefined;

/**
 * What the editor of a number says is wrong, field by field: a limit is a
 * whole number from 0, and a soft limit allows a whole percentage above 0,
 * up to the 32767% the API stores.
 * The parsers are those of the License page's inline editor.
 */
export function numberEditorErrors(
  values: NumberEditorValues,
): NumberEditorErrors {
  if (values.mode !== 'limit') return {};
  const errors: NumberEditorErrors = {};
  const limit = parseThresholdInput(values.limit);
  if (values.limit.trim() === '') errors.limit = `${ERRORS}.limitRequired`;
  else if (limit === null || limit < 0) errors.limit = `${ERRORS}.limitInvalid`;
  if (values.enforcement === 'soft') {
    const percent = parseOveragePercentInput(values.overagePercent);
    if (percent === null) errors.overagePercent = `${ERRORS}.overageInvalid`;
    else if (percent === 0) errors.overagePercent = `${ERRORS}.overageRequired`;
  }
  return errors;
}

/** The value the editor of a number holds, or nothing while a field is wrong. */
export function parseNumberEditor(
  values: NumberEditorValues,
  perResource: boolean,
): MatrixEditValue | undefined {
  if (values.mode === 'notIncluded' || values.mode === 'toDecide') {
    return { kind: 'notIncluded' };
  }
  if (values.mode === 'unlimited') return { kind: 'unlimited', perResource };
  if (Object.keys(numberEditorErrors(values)).length > 0) return undefined;

  return {
    kind: 'limit',
    limit: parseThresholdInput(values.limit) ?? 0,
    overagePercent:
      values.enforcement === 'soft'
        ? (parseOveragePercentInput(values.overagePercent) ?? 0)
        : 0,
    perResource,
  };
}

/** What the editor of a configuration shows. */
export type ConfigEditorValues = {
  mode: 'config' | 'notIncluded' | 'toDecide';
  text: string;
};

export function configEditorValues(value: MatrixEditValue): ConfigEditorValues {
  return value.kind === 'config'
    ? { mode: 'config', text: JSON.stringify(value.value, null, 2) }
    : { mode: 'notIncluded', text: '{}' };
}

/**
 * The key of the message that refuses a configuration, or nothing: a grant's
 * configuration is a JSON object, so an array, a number or broken JSON is
 * refused in the editor, before the server would.
 */
export function configEditorError(values: ConfigEditorValues) {
  if (values.mode !== 'config') return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(values.text);
  } catch {
    return `${ERRORS}.configInvalidJson`;
  }
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? undefined
    : `${ERRORS}.configNotObject`;
}

/** The value the editor of a configuration holds, or nothing while it is wrong. */
export function parseConfigEditor(
  values: ConfigEditorValues,
): MatrixEditValue | undefined {
  if (values.mode !== 'config') return { kind: 'notIncluded' };
  if (configEditorError(values)) return undefined;
  return {
    kind: 'config',
    value: JSON.parse(values.text) as Record<string, unknown>,
  };
}
