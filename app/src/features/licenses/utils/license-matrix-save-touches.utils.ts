import type {
  MatrixDraftCopy,
  MatrixEdit,
} from '../store/license-matrix-buffer-store';

/** One column a save touches: a version with edits, or a draft a save left unfinished. */
export type MatrixSaveTouch = {
  /** This version is a draft a save made and has not finished. */
  copy?: MatrixDraftCopy;
  /** The family's draft, which a published column may continue. */
  draftSlug?: string;
  edits: MatrixEdit[];
  familyKey: string;
  sourceSlug: string;
};

/** The edits of the buffer, version by version, in the order they were made. */
export function groupEditsByVersion(edits: readonly MatrixEdit[]) {
  const byVersion = new Map<string, MatrixEdit[]>();
  for (const edit of edits) {
    byVersion.set(edit.versionSlug, [
      ...(byVersion.get(edit.versionSlug) ?? []),
      edit,
    ]);
  }
  return byVersion;
}

/**
 * The columns a save touches, from the buffer: each version with edits, and
 * each draft a save made and has not finished.
 */
export function touchedColumns(
  edits: readonly MatrixEdit[],
  copies: ReadonlyMap<string, MatrixDraftCopy>,
  draftOf: (familyKey: string) => string | undefined,
): MatrixSaveTouch[] {
  const touches = [...groupEditsByVersion(edits)].map(
    ([sourceSlug, cells]): MatrixSaveTouch => {
      const familyKey = cells[0]?.familyKey ?? '';
      const draftSlug = draftOf(familyKey);
      return {
        copy: copies.get(sourceSlug),
        draftSlug: draftSlug === sourceSlug ? undefined : draftSlug,
        edits: cells,
        familyKey,
        sourceSlug,
      };
    },
  );
  for (const [draftSlug, copy] of copies) {
    if (touches.some((touch) => touch.sourceSlug === draftSlug)) continue;
    touches.push({
      copy,
      edits: [],
      familyKey: copy.familyKey,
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
