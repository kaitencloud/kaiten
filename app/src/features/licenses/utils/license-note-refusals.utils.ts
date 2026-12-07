import {
  isApiError,
  isProblem,
  lookupProblemCode,
  type ProblemCodeTable,
} from '@/lib/errors';

/**
 * The refusals of the notes beside a version's grants, and of a publication
 * they hold. Each answers with its own code, and the three that are about
 * entitlements list them in the problem's `errors`, one entry each, its slug as
 * the value.
 *
 * - `PublishLicense.CellsToDecide` (409): the version still has cells to decide.
 * - `UpdateLicenseEntitlementNotes.ToDecideOnDraftOnly` (422): a mark on a
 *   version that is not a draft. Its note's text alone is allowed.
 * - `UpdateLicenseEntitlementNotes.EntitlementGranted` (409): a mark on a cell
 *   the version grants.
 * - `UpdateLicenseEntitlementNotes.EntitlementIsCombined` (422): a mark on a
 *   combined entitlement, which no version grants.
 */
export type NoteRefusal =
  | 'cellsToDecide'
  | 'entitlementGranted'
  | 'entitlementIsCombined'
  | 'toDecideOnDraftOnly';

const NOTE_REFUSAL_BY_CODE: ProblemCodeTable<NoteRefusal> = {
  'PublishLicense.CellsToDecide': 'cellsToDecide',
  'UpdateLicenseEntitlementNotes.EntitlementGranted': 'entitlementGranted',
  'UpdateLicenseEntitlementNotes.EntitlementIsCombined':
    'entitlementIsCombined',
  'UpdateLicenseEntitlementNotes.ToDecideOnDraftOnly': 'toDecideOnDraftOnly',
};

/** Which refusal of the notes the API answered, when it was one. */
export const getNoteRefusal = (
  code: string | null | undefined,
): NoteRefusal | undefined => lookupProblemCode(NOTE_REFUSAL_BY_CODE, code);

// Typed against the refusals, since no check reads a key built from a value at
// run time. cellsToDecide and entitlementGranted take the entitlements' names
// as {{names}}.
export const NOTE_REFUSAL_KEYS = {
  cellsToDecide: 'Pages.Licenses.Matrix.Refusals.cellsToDecide',
  entitlementGranted: 'Pages.Licenses.Matrix.Refusals.entitlementGranted',
  entitlementIsCombined: 'Pages.Licenses.Matrix.Refusals.entitlementIsCombined',
  toDecideOnDraftOnly: 'Pages.Licenses.Matrix.Refusals.toDecideOnDraftOnly',
} as const satisfies Record<NoteRefusal, string>;

/** The entitlement slugs a refusal lists in its `errors`, in their order. */
export const getRefusedEntitlementSlugs = (
  errors: ReadonlyArray<{ value?: unknown }> | null | undefined,
): string[] =>
  (errors ?? []).flatMap((entry) =>
    typeof entry.value === 'string' ? [entry.value] : [],
  );

/**
 * What a refusal of the notes says, in the person's words, with the names of
 * the entitlements it lists; nothing when the error is not one of them.
 */
export function describeNoteRefusal(
  error: unknown,
  t: (key: string, values?: Record<string, unknown>) => string,
  nameOf: (entitlementSlug: string) => string,
): string | undefined {
  if (!isApiError(error) || !isProblem(error.data)) return undefined;
  const refusal = getNoteRefusal(error.data.code);
  if (!refusal) return undefined;
  return t(NOTE_REFUSAL_KEYS[refusal], {
    names: getRefusedEntitlementSlugs(error.data.errors).map(nameOf).join(', '),
  });
}
