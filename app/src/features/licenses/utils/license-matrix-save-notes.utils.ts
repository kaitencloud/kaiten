import type {
  MatrixCellRef,
  MatrixEdit,
  MatrixNoteEdit,
} from '../store/license-matrix-buffer-store';
import type { MatrixGrantMap } from './license-matrix-grants.utils';
import {
  applyNoteEdits,
  copiedNotes,
  diffNoteEntries,
  EMPTY_NOTE,
  type MatrixNote,
  type MatrixNoteMap,
  sameNote,
} from './license-matrix-notes.utils';
import type {
  MatrixColumnPlan,
  MatrixNotePlan,
  MatrixPlannedNoteChange,
  MatrixVersionState,
} from './license-matrix-save.types';

/**
 * The notes of a save, as pure functions: which note edits a plan writes and
 * where, what each version's notes become, and how a mark and a grant, which
 * the server never keeps together on one cell, are settled before anything is
 * sent.
 *
 * A note edit made in a draft column is written on that draft. In a published
 * or archived column, its text is written in place, on that version, since it
 * changes nothing an instance sees; a mark ("to decide"), which only a draft
 * has, goes with the column's values to its draft. On a new draft it lands on
 * the text copied from the base; on the family's draft, on that draft's own
 * text, unless the person changed the text with the mark (`marksOnDraft`).
 */

const EMPTY: MatrixNoteMap = new Map();

export const EMPTY_NOTE_PLAN: MatrixNotePlan = {
  changes: [],
  copied: [],
  current: EMPTY,
  entries: [],
  moved: [],
  target: EMPTY,
};

const refOf = (edit: MatrixNoteEdit): MatrixCellRef => ({
  entitlementSlug: edit.entitlementSlug,
  versionSlug: edit.versionSlug,
});

/** The note edits of a non-draft column that go to its draft: the marks. */
export const marksOf = (notes: readonly MatrixNoteEdit[]) =>
  notes.filter((edit) => edit.after.toDecide);

/**
 * The marks of a published column as they go to the family's draft it
 * continues: the mark is carried onto the draft's own text, which the column
 * never showed. The column's text goes with it only when the person changed
 * it, so a mark alone never erases what the draft says.
 */
export const marksOnDraft = (
  marks: readonly MatrixNoteEdit[],
  draft: MatrixNoteMap,
): MatrixNoteEdit[] =>
  marks.map((edit) =>
    edit.after.note !== edit.before.note
      ? edit
      : {
          ...edit,
          after: {
            note: draft.get(edit.entitlementSlug)?.note ?? '',
            toDecide: true,
          },
        },
  );

/** The note edits of a non-draft column written on that version, in place: the rest. */
export const textsOf = (notes: readonly MatrixNoteEdit[]) =>
  notes.filter((edit) => !edit.after.toDecide);

/**
 * What a version's notes become: `start` with each layer's edits applied in
 * order, and the cells edited whose note changes, from what `reviewed` holds.
 */
export function planNotes(input: {
  /** What the version written holds now: nothing for a new draft. */
  current: MatrixNoteMap;
  layers: readonly (readonly MatrixNoteEdit[])[];
  /** What the edits are applied on. */
  start: MatrixNoteMap;
  /** What the review compares with: for a new draft, its base's notes. */
  reviewed: MatrixNoteMap;
  /** The edits that leave the buffer's columns for the version written. */
  moved: readonly MatrixNoteEdit[];
}): MatrixNotePlan {
  const target = input.layers.reduce<MatrixNoteMap>(
    (notes, edits) => applyNoteEdits(notes, edits),
    input.start,
  );
  return withTarget(
    {
      ...EMPTY_NOTE_PLAN,
      current: input.current,
      moved: input.moved.map(refOf),
    },
    target,
    input.layers.flat(),
    input.reviewed,
  );
}

/** A plan's notes with their target, and what follows from it. */
function withTarget(
  plan: MatrixNotePlan,
  target: MatrixNoteMap,
  edits: readonly MatrixNoteEdit[],
  reviewed: MatrixNoteMap,
): MatrixNotePlan {
  const edited = [...new Set(edits.map((edit) => edit.entitlementSlug))];
  const changes = edited.flatMap(
    (entitlementSlug): MatrixPlannedNoteChange[] => {
      const before = reviewed.get(entitlementSlug) ?? EMPTY_NOTE;
      const after = target.get(entitlementSlug) ?? EMPTY_NOTE;
      return sameNote(before, after)
        ? []
        : [{ after, before, entitlementSlug }];
    },
  );
  return {
    ...plan,
    changes,
    entries: diffNoteEntries(plan.current, target),
    target,
  };
}

/** The notes a new draft starts with: the text of its base's. */
export const draftStartNotes = (base: MatrixVersionState) =>
  copiedNotes(base.notes);

/** The notes a new draft takes from its base and that no cell changed. */
export const copiedOnly = (plan: MatrixNotePlan, base: MatrixNoteMap) =>
  [...copiedNotes(base).keys()].filter(
    (slug) =>
      plan.target.has(slug) &&
      !plan.changes.some((change) => change.entitlementSlug === slug),
  );

/**
 * Settles each cell that would end with both a grant and a mark, which the
 * server refuses: the last column to touch it wins, a value its grant, "to
 * decide" its mark. A mark kept removes the grant, even a `BOOLEAN` at
 * `false` that reads "not included"; a grant kept clears the mark, and the
 * note keeps its text. A cell no edit touches keeps what the server holds,
 * which never has both.
 */
export function settleMarks(
  grants: MatrixGrantMap,
  notes: MatrixNotePlan,
  layers: ReadonlyArray<{
    edits: readonly MatrixEdit[];
    notes: readonly MatrixNoteEdit[];
  }>,
  reviewed: MatrixNoteMap,
): { grants: MatrixGrantMap; notes: MatrixNotePlan } {
  const last = new Map<string, 'grant' | 'mark'>();
  for (const layer of layers) {
    for (const edit of layer.edits) {
      if (edit.after.kind !== 'notIncluded') {
        last.set(edit.entitlementSlug, 'grant');
      }
    }
    for (const edit of layer.notes) {
      if (edit.after.toDecide) last.set(edit.entitlementSlug, 'mark');
    }
  }
  const settledGrants = new Map(grants);
  const settledNotes = new Map(notes.target);
  for (const [slug, note] of notes.target) {
    if (!note.toDecide || !grants.has(slug)) continue;
    if (last.get(slug) === 'grant') {
      const kept: MatrixNote = { note: note.note, toDecide: false };
      if (kept.note === '') settledNotes.delete(slug);
      else settledNotes.set(slug, kept);
    } else {
      settledGrants.delete(slug);
    }
  }
  const edits = layers.flatMap((layer) => layer.notes);
  return {
    grants: settledGrants,
    notes: withTarget(notes, settledNotes, edits, reviewed),
  };
}

/**
 * The note edits the buffer keeps for the version a plan writes on, once it is
 * known: one per note still to write, from what the version holds to what it
 * gets. They go once the notes' write went through, so after a failure the
 * buffer holds them on the draft made, and the next save writes them there
 * instead of copying the notes again.
 */
export function restatedNoteEdits(
  plan: MatrixColumnPlan,
  targetSlug: string,
): MatrixNoteEdit[] {
  return plan.notes.entries.map(({ entitlementSlug, ...after }) => ({
    after,
    before: plan.notes.current.get(entitlementSlug) ?? EMPTY_NOTE,
    entitlementSlug,
    familyKey: plan.familyKey,
    versionSlug: targetSlug,
  }));
}

/**
 * The plan of the note texts of a published or archived column, written on
 * that version in place, or nothing when it has none.
 */
export function planInPlaceNotes(
  source: MatrixVersionState,
  notes: readonly MatrixNoteEdit[],
  familyKey: string,
): MatrixColumnPlan | undefined {
  const texts = textsOf(notes);
  if (texts.length === 0 || source.gone) return undefined;
  const slug = source.license.slug ?? '';
  return {
    changes: [],
    copied: [],
    copyFrom: undefined,
    create: false,
    current: source.grants,
    draft: undefined,
    familyKey,
    forget: [],
    inPlace: true,
    metered: [],
    notes: planNotes({
      current: source.notes,
      layers: [texts],
      moved: texts,
      reviewed: source.notes,
      start: source.notes,
    }),
    ops: [],
    source: source.license,
    sourceSlug: slug,
    sources: [{ license: source.license, slug }],
    target: source.grants,
    targetSlug: slug,
  };
}
