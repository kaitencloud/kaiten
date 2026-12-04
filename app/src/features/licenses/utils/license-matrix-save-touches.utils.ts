import type {
  MatrixDraftCopy,
  MatrixEdit,
  MatrixNoteEdit,
} from '../store/license-matrix-buffer-store';

/** One column a save touches: a version with edits, or a draft a save left unfinished. */
export type MatrixSaveTouch = {
  /** This version is a draft a save made and has not finished. */
  copy?: MatrixDraftCopy;
  /** The family's draft, which a published column may continue. */
  draftSlug?: string;
  edits: MatrixEdit[];
  familyKey: string;
  /** The cells of the column whose note is changed. */
  notes: MatrixNoteEdit[];
  sourceSlug: string;
};

/** The edits of the buffer, version by version, in the order they were made. */
export function groupEditsByVersion<T extends { versionSlug: string }>(
  edits: readonly T[],
) {
  const byVersion = new Map<string, T[]>();
  for (const edit of edits) {
    byVersion.set(edit.versionSlug, [
      ...(byVersion.get(edit.versionSlug) ?? []),
      edit,
    ]);
  }
  return byVersion;
}

/**
 * The columns a save touches, from the buffer: each version with edits, of
 * its grants or of its notes, and each draft a save made and has not finished.
 */
export function touchedColumns(
  edits: readonly MatrixEdit[],
  copies: ReadonlyMap<string, MatrixDraftCopy>,
  draftOf: (familyKey: string) => string | undefined,
  notes: readonly MatrixNoteEdit[] = [],
): MatrixSaveTouch[] {
  const grantsBy = groupEditsByVersion(edits);
  const notesBy = groupEditsByVersion(notes);
  const slugs = [...new Set([...grantsBy.keys(), ...notesBy.keys()])];
  const touches = slugs.map((sourceSlug): MatrixSaveTouch => {
    const cells = grantsBy.get(sourceSlug) ?? [];
    const noteCells = notesBy.get(sourceSlug) ?? [];
    const familyKey = cells[0]?.familyKey ?? noteCells[0]?.familyKey ?? '';
    const draftSlug = draftOf(familyKey);
    return {
      copy: copies.get(sourceSlug),
      draftSlug: draftSlug === sourceSlug ? undefined : draftSlug,
      edits: cells,
      familyKey,
      notes: noteCells,
      sourceSlug,
    };
  });
  for (const [draftSlug, copy] of copies) {
    if (touches.some((touch) => touch.sourceSlug === draftSlug)) continue;
    touches.push({
      copy,
      edits: [],
      familyKey: copy.familyKey,
      notes: [],
      sourceSlug: draftSlug,
    });
  }
  return touches;
}

/** Every version a save reads again before it writes. */
export const versionsToRead = (touches: readonly MatrixSaveTouch[]) => [
  ...new Set(
    touches.flatMap((touch) =>
      touch.draftSlug
        ? [touch.sourceSlug, touch.draftSlug]
        : [touch.sourceSlug],
    ),
  ),
];

/** The bases whose prices a save may copy: each touched version, and the base of each unfinished draft. */
export const basesToCheck = (touches: readonly MatrixSaveTouch[]) => [
  ...new Set(
    touches.flatMap((touch) =>
      touch.copy ? [touch.sourceSlug, touch.copy.baseSlug] : [touch.sourceSlug],
    ),
  ),
];
