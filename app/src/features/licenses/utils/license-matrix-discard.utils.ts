import type { TFunction } from 'i18next';
import type { LicenseMatrixBufferStoreState, MatrixDraftCopy } from '../store';

const KEY = 'Pages.Licenses.Matrix.Discard';

/** A draft a save made and did not finish, and the version it copies from, by name. */
export type MatrixUnfinishedDraft = { base: string; draft: string };

/** What an unfinished draft may still be waiting for besides its grants and notes. */
export type MatrixDraftCopyParts = {
  /** Billing is on: the base's prices are copied. */
  prices: boolean;
  /** AI credits are on: the base's conversion rules are copied. */
  rules: boolean;
};

/**
 * The drafts a save left unfinished, each with the version it was made from,
 * by the names the matrix gives them (`versionName`).
 */
export function unfinishedDrafts(
  copies: ReadonlyMap<string, MatrixDraftCopy>,
  versionName: (slug: string) => string,
): MatrixUnfinishedDraft[] {
  return [...copies].map(([draftSlug, copy]) => ({
    base: versionName(copy.baseSlug),
    draft: versionName(draftSlug),
  }));
}

/**
 * The drafts that existed before a save that wrote part of what it carried
 * there and then stopped, by name: those that still have a change in the
 * buffer, which discarding drops while the part written stays. A draft
 * remembered as unfinished is said apart (`unfinishedDrafts`).
 */
export function partlyWrittenDrafts(
  state: Pick<
    LicenseMatrixBufferStoreState,
    'copies' | 'edits' | 'notes' | 'partlyWritten'
  >,
  versionName: (slug: string) => string,
): string[] {
  return [...state.partlyWritten]
    .filter(
      (slug) =>
        !state.copies.has(slug) &&
        (state.edits.has(slug) || state.notes.has(slug)),
    )
    .map(versionName);
}

/**
 * What discarding drops, said in full. The edits go back to their saved
 * values, none of them having been sent. A draft that existed, on which a
 * save wrote part of the changes before it stopped (`partial`), keeps that
 * part and goes without the rest. An unfinished draft stays on the server
 * with what its save wrote: what its record still holds to write there (the grants and notes left of its base and its edits, and, from
 * where its copy stopped, its base's prices where billing is on and
 * conversion rules where AI credits are) is forgotten, and nothing marks the
 * draft as unfinished any more.
 */
export function matrixDiscardDescription(
  t: TFunction,
  language: string,
  count: number,
  drafts: readonly MatrixUnfinishedDraft[],
  parts: MatrixDraftCopyParts,
  partial: readonly string[] = [],
): string {
  if (drafts.length === 0 && partial.length === 0) {
    return t(`${KEY}.description`);
  }
  const list = (items: readonly string[]) =>
    new Intl.ListFormat(language, { type: 'conjunction' }).format(items);
  const sentences = [
    ...(count > 0 ? [t(`${KEY}.edits`)] : []),
    ...(partial.length > 0
      ? [t(`${KEY}.partial`, { count: partial.length, drafts: list(partial) })]
      : []),
  ];
  if (drafts.length === 0) return sentences.join(' ');
  const lacks = [
    t(`${KEY}.Lacks.grants`),
    t(`${KEY}.Lacks.notes`),
    ...(parts.prices ? [t(`${KEY}.Lacks.prices`)] : []),
    ...(parts.rules ? [t(`${KEY}.Lacks.rules`)] : []),
  ];
  const unfinished = t(`${KEY}.unfinished`, {
    bases: list([...new Set(drafts.map((draft) => draft.base))]),
    count: drafts.length,
    drafts: list(drafts.map((draft) => draft.draft)),
    lacks: list(lacks),
  });
  return [...sentences, unfinished].join(' ');
}
