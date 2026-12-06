import type { TFunction } from 'i18next';
import type { LicenseMatrixBufferStoreState, MatrixDraftCopy } from '../store';

const KEY = 'Pages.Licenses.Matrix.Discard';

/**
 * A draft a save made and did not finish, and the version it copies from, by
 * name, with what the buffer still holds to write there: grants (copied from
 * the base, or edits carried to it) and notes.
 */
export type MatrixUnfinishedDraft = {
  base: string;
  draft: string;
  grants: boolean;
  notes: boolean;
};

/** What an unfinished draft may still be waiting for besides its grants and notes. */
export type MatrixDraftCopyParts = {
  /** Billing is on: the base's prices are copied. */
  prices: boolean;
  /** AI credits are on: the base's conversion rules are copied. */
  rules: boolean;
};

/**
 * The drafts a save left unfinished, each with the version it was made from,
 * by the names the matrix gives them (`versionName`), and whether grants and
 * notes are still to be written there.
 */
export function unfinishedDrafts(
  state: Pick<LicenseMatrixBufferStoreState, 'copies' | 'edits' | 'notes'>,
  versionName: (slug: string) => string,
): MatrixUnfinishedDraft[] {
  return [...state.copies].map(
    ([draftSlug, copy]: [string, MatrixDraftCopy]) => ({
      base: versionName(copy.baseSlug),
      draft: versionName(draftSlug),
      grants:
        copy.unmarked.size > 0 || (state.edits.get(draftSlug)?.size ?? 0) > 0,
      notes: (state.notes.get(draftSlug)?.size ?? 0) > 0,
    }),
  );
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
 * with what its save wrote: what the buffer still holds to write there is
 * forgotten, and nothing marks the draft as unfinished any more. That is the
 * grants and notes it still holds for that draft, if any, and, since the
 * record does not say how far the copy of the base went, the base's prices
 * where billing is on and conversion rules where AI credits are. Drafts that
 * lack the same are said together.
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
  const lacksOf = (draft: MatrixUnfinishedDraft) => [
    ...(draft.grants ? [t(`${KEY}.Lacks.grants`)] : []),
    ...(draft.notes ? [t(`${KEY}.Lacks.notes`)] : []),
    ...(parts.prices ? [t(`${KEY}.Lacks.prices`)] : []),
    ...(parts.rules ? [t(`${KEY}.Lacks.rules`)] : []),
  ];
  const groups = new Map<
    string,
    { drafts: MatrixUnfinishedDraft[]; lacks: string[] }
  >();
  for (const draft of drafts) {
    const lacks = lacksOf(draft);
    const key = lacks.join('\n');
    groups.set(key, {
      drafts: [...(groups.get(key)?.drafts ?? []), draft],
      lacks,
    });
  }
  const unfinished = [...groups.values()].map(({ drafts: group, lacks }) => {
    const values = {
      bases: list([...new Set(group.map((draft) => draft.base))]),
      count: group.length,
      drafts: list(group.map((draft) => draft.draft)),
      lacks: list(lacks),
    };
    return lacks.length > 0
      ? t(`${KEY}.unfinished`, values)
      : t(`${KEY}.unfinishedComplete`, values);
  });
  return [...sentences, ...unfinished].join(' ');
}
