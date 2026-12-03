import type { MatrixNoteEdit } from './license-matrix-buffer-notes';
import type {
  LicenseMatrixBufferStoreState,
  MatrixEdit,
} from './license-matrix-buffer-store';

// Selectors: what the matrix, and the review after it, read of the buffer.

/** The edit of one cell, if any. */
export const selectMatrixEdit = (
  state: LicenseMatrixBufferStoreState,
  versionSlug: string,
  entitlementSlug: string,
) => state.edits.get(versionSlug)?.get(entitlementSlug);

/** The note edit of one cell, if any. */
export const selectMatrixNoteEdit = (
  state: LicenseMatrixBufferStoreState,
  versionSlug: string,
  entitlementSlug: string,
) => state.notes.get(versionSlug)?.get(entitlementSlug);

/** How many cells are changed and not saved: their grant, their note, or both. */
export const selectMatrixEditCount = (state: LicenseMatrixBufferStoreState) => {
  let count = 0;
  for (const cells of state.edits.values()) count += cells.size;
  for (const [versionSlug, notes] of state.notes) {
    const cells = state.edits.get(versionSlug);
    for (const slug of notes.keys()) if (!cells?.has(slug)) count += 1;
  }
  return count;
};

/** How many drafts a save made are not finished. */
export const selectMatrixPendingCopyCount = (
  state: LicenseMatrixBufferStoreState,
) => state.copies.size;

/** Whether a version has a change not saved, or is a draft a save left unfinished. */
export const selectMatrixVersionUnsaved = (
  state: LicenseMatrixBufferStoreState,
  versionSlug: string,
) =>
  state.edits.has(versionSlug) ||
  state.notes.has(versionSlug) ||
  state.copies.has(versionSlug);

/**
 * Whether one of `publishedSlugs`, the published versions of a family, has a
 * change that a save puts on the family's draft by default: a value, or a
 * mark. Their note texts are written on them in place, and are not counted.
 */
export const selectMatrixDraftContinued = (
  state: LicenseMatrixBufferStoreState,
  publishedSlugs: readonly string[],
) =>
  publishedSlugs.some(
    (slug) =>
      state.edits.has(slug) ||
      [...(state.notes.get(slug)?.values() ?? [])].some(
        (edit) => edit.after.toDecide,
      ),
  );

/** How many versions have a cell changed, its grant or its note. */
export const selectMatrixEditedVersionCount = (
  state: LicenseMatrixBufferStoreState,
) => new Set([...state.edits.keys(), ...state.notes.keys()]).size;

/** Every edit, version by version, in the order they were first made. */
export const selectMatrixEdits = (
  state: LicenseMatrixBufferStoreState,
): MatrixEdit[] =>
  [...state.edits.values()].flatMap((cells) => [...cells.values()]);

/** Every note edit, version by version, in the order they were first made. */
export const selectMatrixNoteEdits = (
  state: LicenseMatrixBufferStoreState,
): MatrixNoteEdit[] =>
  [...state.notes.values()].flatMap((cells) => [...cells.values()]);
