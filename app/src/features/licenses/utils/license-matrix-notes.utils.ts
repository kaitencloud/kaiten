import type { LicenseEntitlementNoteEntry } from '@/api-client';
import type { MatrixVersionGrants } from '../queries/license-matrix-query-options';
import type { MatrixCellValue } from './license-matrix-cells.utils';

/**
 * The note of a cell: a text kept beside the grant, and whether the cell is to
 * decide. It is an object of its own on the server, one per version and
 * entitlement, which the grant's writes never touch. "To decide" exists on a
 * draft only, and never with a grant: the grant is the decision.
 */
export type MatrixNote = { note: string; toDecide: boolean };

/** The notes of one version, by entitlement slug. A cell with none is absent. */
export type MatrixNoteMap = ReadonlyMap<string, MatrixNote>;

/** The notes of every version, by version slug, then by entitlement slug. */
export type MatrixNoteIndex = ReadonlyMap<string, MatrixNoteMap>;

/** One entry of the write of a version's notes: an empty one removes the note. */
export type MatrixNoteEntry = LicenseEntitlementNoteEntry;

/** At most this many characters, as the API counts them (code points). */
export const MATRIX_NOTE_MAX_LENGTH = 500;

export const EMPTY_NOTE: MatrixNote = { note: '', toDecide: false };

/** The characters of a note as the API counts them: code points, not UTF-16 units. */
export const countNoteCharacters = (text: string) => Array.from(text).length;

/** No text and not to decide: no note at all. */
export const isEmptyNote = (note: MatrixNote) =>
  note.note === '' && !note.toDecide;

export const sameNote = (a: MatrixNote, b: MatrixNote) =>
  a.note === b.note && a.toDecide === b.toDecide;

/** A note as written: its text trimmed, so that a text of spaces is none. */
export const normalizeNote = (note: MatrixNote): MatrixNote => ({
  note: note.note.trim(),
  toDecide: note.toDecide,
});

export function indexMatrixNotes(
  versions: readonly Pick<MatrixVersionGrants, 'entitlementNotes' | 'slug'>[],
): MatrixNoteIndex {
  return new Map(
    versions.map((version) => [
      version.slug,
      noteMapOf(version.entitlementNotes ?? []),
    ]),
  );
}

export const noteMapOf = (
  notes: ReadonlyArray<{
    entitlementSlug: string;
    note: string;
    toDecide: boolean;
  }>,
): MatrixNoteMap =>
  new Map(
    notes.map((item) => [
      item.entitlementSlug,
      { note: item.note, toDecide: item.toDecide },
    ]),
  );

/** The note of one cell, or the empty one. */
export const noteOf = (
  notes: MatrixNoteIndex | undefined,
  versionSlug: string,
  entitlementSlug: string,
): MatrixNote => notes?.get(versionSlug)?.get(entitlementSlug) ?? EMPTY_NOTE;

/**
 * What a cell reads, its note's mark included: a cell to decide reads "to
 * decide", a value of its own, whatever its grant says (the server never
 * keeps both). A combined entitlement is never to decide.
 */
export function shownCell(
  cell: MatrixCellValue,
  note: MatrixNote,
): MatrixCellValue {
  return note.toDecide && cell.kind !== 'combined'
    ? { kind: 'toDecide' }
    : cell;
}

/** `start` with each cell's note replaced: an empty one goes. */
export function applyNoteEdits(
  start: MatrixNoteMap,
  edits: ReadonlyArray<{ after: MatrixNote; entitlementSlug: string }>,
): Map<string, MatrixNote> {
  const target = new Map(start);
  for (const edit of edits) {
    if (isEmptyNote(edit.after)) target.delete(edit.entitlementSlug);
    else target.set(edit.entitlementSlug, edit.after);
  }
  return target;
}

/**
 * What a new draft takes of its base's notes: their text. A published base has
 * no mark, and a draft's marks are about the draft: a copy starts decided.
 */
export function copiedNotes(base: MatrixNoteMap): Map<string, MatrixNote> {
  return new Map(
    [...base].flatMap(([slug, note]) =>
      note.note === '' ? [] : [[slug, { note: note.note, toDecide: false }]],
    ),
  );
}

/**
 * The entries that bring a version's notes from `current` to `target`: one
 * per cell whose note differs, an empty one for a note that goes, sorted by
 * entitlement. Nothing else is listed, so a cell nobody touched keeps the note
 * it has on the server.
 */
export function diffNoteEntries(
  current: MatrixNoteMap,
  target: MatrixNoteMap,
): MatrixNoteEntry[] {
  const slugs = new Set([...current.keys(), ...target.keys()]);
  return [...slugs].sort().flatMap((entitlementSlug) => {
    const before = current.get(entitlementSlug) ?? EMPTY_NOTE;
    const after = target.get(entitlementSlug) ?? EMPTY_NOTE;
    return sameNote(before, after) ? [] : [{ entitlementSlug, ...after }];
  });
}

/** How many cells of a version are to decide. */
export const countToDecide = (notes: MatrixNoteMap | undefined) =>
  [...(notes?.values() ?? [])].filter((note) => note.toDecide).length;
