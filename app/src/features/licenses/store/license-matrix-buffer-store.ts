import { Store } from '@tanstack/react-store';
import type { MatrixGrantMap } from '../utils/license-matrix-grants.utils';
import {
  type MatrixEditDestination,
  type MatrixEditValue,
  sameMatrixValue,
} from '../utils/license-matrix-edit.utils';
import {
  restateHeldIn,
  withoutHeld,
  withVersionCells,
} from './license-matrix-buffer-index';
import {
  type MatrixCellRef,
  type MatrixNoteEdit,
  type MatrixNoteEditIndex,
  restateNotesIn,
  type SetMatrixNoteInput,
  setNoteIn,
  withoutNoteEdits,
  withoutNotes,
} from './license-matrix-buffer-notes';

export type {
  MatrixCellRef,
  MatrixNoteEdit,
  MatrixNoteEditIndex,
  SetMatrixNoteInput,
} from './license-matrix-buffer-notes';

/**
 * One unsaved change of the matrix: what one cell is set to.
 *
 * - `versionSlug` is the version of the column the cell was edited in. For a
 *   published column (`destination: 'newDraft'`), it is the base the new draft
 *   of `familyKey` is made from; for a draft column (`'version'`), the draft
 *   the change is written on.
 * - `before` is what the matrix had loaded when the cell was first edited.
 *   It is kept when the matrix is read again, so that the save can tell a cell
 *   that changed on the server since from one that did not.
 */
export type MatrixEdit = {
  after: MatrixEditValue;
  before: MatrixEditValue;
  destination: MatrixEditDestination;
  entitlementSlug: string;
  familyKey: string;
  versionSlug: string;
};

/** The edits by version slug, then by entitlement slug. */
export type MatrixEditIndex = ReadonlyMap<
  string,
  ReadonlyMap<string, MatrixEdit>
>;

/**
 * A draft a save made from a published version and has not finished: the
 * base whose prices (and conversion rules) it takes, and the grants copied
 * from that base that no cell can mark and that are not written yet (a
 * `BOOLEAN` at `false`, which reads "not included", a grant of an entitlement
 * the catalogue lost or a combined one). Everything else the draft is to hold
 * is an edit of the buffer, so that undoing it is not written behind the
 * person's back.
 */
export type MatrixDraftCopy = {
  baseSlug: string;
  familyKey: string;
  unmarked: MatrixGrantMap;
};

export type LicenseMatrixBufferStoreState = {
  /**
   * The drafts a save made and has not finished, by draft slug. The next save
   * writes what is left of each one's `unmarked` grants, with the edits of
   * the draft, and finishes the copy of the prices from where it stopped, so
   * a grant the buffer cannot mark (a `BOOLEAN` at `false` copied as it is)
   * is not lost.
   */
  copies: ReadonlyMap<string, MatrixDraftCopy>;
  edits: MatrixEditIndex;
  /** The cells whose note (its text or its mark) is changed, beside their grant edits. */
  notes: MatrixNoteEditIndex;
  /**
   * The drafts that existed before a save, on which it wrote part of what it
   * carried and then stopped: they hold some of the person's changes already,
   * and the rest is still in the buffer. Forgotten once a save brings the
   * draft to its target (`finishCopy`), or when the buffer is discarded.
   */
  partlyWritten: ReadonlySet<string>;
};

/** What the cell editor sends: the edit, with the value the matrix shows as saved. */
export type SetMatrixEditInput = Omit<MatrixEdit, 'after' | 'before'> & {
  /** The value the matrix has loaded for the cell. */
  loaded: MatrixEditValue;
  value: MatrixEditValue;
};

export type LicenseMatrixBufferStoreActions = {
  /** Drops every edit and every unfinished copy: the toolbar's Discard, once confirmed. */
  discardAll: () => void;
  /**
   * Drops the edits a save carried, each only while its cell still holds it
   * as the save read it: an edit made since stays, on its version.
   */
  discardEdits: (edits: readonly MatrixEdit[]) => void;
  /** As `discardEdits`, for note edits: what a save does once their notes are written. */
  discardNoteEdits: (edits: readonly MatrixNoteEdit[]) => void;
  /** Drops the note edits of some cells, whatever they hold: Reload, Drop and the editor's undo. */
  discardNotes: (cells: readonly MatrixCellRef[]) => void;
  /**
   * Drops every grant edit of one version, whatever it holds: the review's
   * "Drop these changes", on a column that cannot be saved.
   */
  discardVersion: (versionSlug: string) => void;
  /** The draft is finished, or no longer one: forget it, as unfinished and as partly written. */
  finishCopy: (draftSlug: string) => void;
  /** A save wrote on a draft that existed before it, and has not finished it yet. */
  markPartlyWritten: (draftSlug: string) => void;
  /**
   * Moves the edits a save writes on a version there: the edits it carried
   * go (as `discardEdits` drops them), and `edits`, one per write still to
   * send, are set on `toVersionSlug` where the cell holds no edit. The other
   * edits of that version stay, and so does one made since. Each write that
   * goes through then drops its own (`settleWrite`), so a save that failed
   * half-way leaves what is left on that version, and saving again completes
   * it instead of opening a second draft.
   */
  restate: (
    carried: readonly MatrixEdit[],
    toVersionSlug: string,
    edits: readonly MatrixEdit[],
  ) => void;
  /**
   * The note edits a save moves to the version it writes: `moved`, as the
   * save read them, go, and `edits`, one per note still to write there, are
   * set on `toVersionSlug`, never over a note set since.
   */
  restateNotes: (
    moved: readonly MatrixNoteEdit[],
    toVersionSlug: string,
    edits: readonly MatrixNoteEdit[],
  ) => void;
  /**
   * Puts one cell's grant back to what the matrix had loaded: its edit goes,
   * and so does its grant still to copy on a draft a save left unfinished:
   * the review's Reload. The note is left.
   */
  revert: (versionSlug: string, entitlementSlug: string) => void;
  /** Puts one cell back as a whole, its grant and its note: the editor's undo. */
  revertCell: (versionSlug: string, entitlementSlug: string) => void;
  /** A save made `draftSlug`: remembered until it reaches its target and has its prices. */
  startCopy: (draftSlug: string, copy: MatrixDraftCopy) => void;
  /**
   * One write of a save went through: the cell's grant still to copy on an
   * unfinished draft goes, and so does `written`, the edit that write
   * stood for, while the cell still holds it.
   */
  settleWrite: (
    versionSlug: string,
    entitlementSlug: string,
    written: MatrixEdit | undefined,
  ) => void;
  /**
   * Sets a cell. A value equal to what was loaded removes the edit. On a draft
   * a save left unfinished, the cell is the person's from then on: its grant
   * still to copy is dropped.
   */
  setEdit: (input: SetMatrixEditInput) => void;
  /** Sets a cell's note; a note set back to what was loaded removes the edit. */
  setNote: (input: SetMatrixNoteInput) => void;
};

/** The unfinished copies, without the grant of one cell of one draft. */
function withoutUnmarked(
  copies: ReadonlyMap<string, MatrixDraftCopy>,
  draftSlug: string,
  entitlementSlug: string,
): ReadonlyMap<string, MatrixDraftCopy> {
  const copy = copies.get(draftSlug);
  if (!copy?.unmarked.has(entitlementSlug)) return copies;
  const unmarked = new Map(copy.unmarked);
  unmarked.delete(entitlementSlug);
  return new Map(copies).set(draftSlug, { ...copy, unmarked });
}

/** Two edits of a cell are one: the same value, from the same start. */
const sameEdit = (a: MatrixEdit, b: MatrixEdit) =>
  sameMatrixValue(a.after, b.after) && sameMatrixValue(a.before, b.before);

const withVersion = (
  edits: MatrixEditIndex,
  versionSlug: string,
  update: (cells: Map<string, MatrixEdit>) => void,
): MatrixEditIndex => withVersionCells(edits, versionSlug, update);

/**
 * The matrix's buffer: every cell changed and not saved, keyed by version
 * slug and entitlement slug. Nothing is sent from here; the save reads it.
 * It lives as long as the matrix is mounted, so it outlasts a new read of the
 * matrix and a change of the URL (another version picked, differences only,
 * the search), and a cell keeps its edit while it is out of view.
 */
export function createLicenseMatrixBufferStore() {
  const store = new Store<LicenseMatrixBufferStoreState>({
    copies: new Map(),
    edits: new Map(),
    notes: new Map(),
    partlyWritten: new Set<string>(),
  });
  const update = (change: (edits: MatrixEditIndex) => MatrixEditIndex) =>
    store.setState((state) => ({ ...state, edits: change(state.edits) }));
  // One cell changes: its edit, and, on a draft a save left unfinished, what
  // it was still to copy there, which goes.
  const updateCell = (
    versionSlug: string,
    entitlementSlug: string,
    change: (cells: Map<string, MatrixEdit>) => void,
  ) =>
    store.setState((state) => ({
      ...state,
      copies: withoutUnmarked(state.copies, versionSlug, entitlementSlug),
      edits: withVersion(state.edits, versionSlug, change),
    }));
  const updateNotes = (
    change: (notes: MatrixNoteEditIndex) => MatrixNoteEditIndex,
  ) => store.setState((state) => ({ ...state, notes: change(state.notes) }));

  const actions: LicenseMatrixBufferStoreActions = {
    // A copy of prices left unfinished is forgotten too: the License page's
    // prices tab can still finish it.
    discardAll: () =>
      store.setState(() => ({
        copies: new Map(),
        edits: new Map(),
        notes: new Map(),
        partlyWritten: new Set<string>(),
      })),

    discardEdits: (carried) =>
      update((edits) => withoutHeld(edits, carried, sameEdit)),

    discardNoteEdits: (carried) =>
      updateNotes((notes) => withoutNoteEdits(notes, carried)),

    discardNotes: (cells) => updateNotes((notes) => withoutNotes(notes, cells)),

    discardVersion: (versionSlug) =>
      update((edits) =>
        withVersion(edits, versionSlug, (cells) => cells.clear()),
      ),

    finishCopy: (draftSlug) =>
      store.setState((state) => {
        const copies = new Map(state.copies);
        copies.delete(draftSlug);
        const partlyWritten = new Set(state.partlyWritten);
        partlyWritten.delete(draftSlug);
        return { ...state, copies, partlyWritten };
      }),

    markPartlyWritten: (draftSlug) =>
      store.setState((state) =>
        state.partlyWritten.has(draftSlug)
          ? state
          : {
              ...state,
              partlyWritten: new Set(state.partlyWritten).add(draftSlug),
            },
      ),

    restate: (carried, toVersionSlug, restated) =>
      update((edits) =>
        restateHeldIn(edits, carried, toVersionSlug, restated, sameEdit),
      ),

    restateNotes: (moved, toVersionSlug, edits) =>
      updateNotes((notes) =>
        restateNotesIn(notes, moved, toVersionSlug, edits),
      ),

    revert: (versionSlug, entitlementSlug) =>
      updateCell(versionSlug, entitlementSlug, (cells) =>
        cells.delete(entitlementSlug),
      ),

    revertCell: (versionSlug, entitlementSlug) => {
      actions.revert(versionSlug, entitlementSlug);
      actions.discardNotes([{ entitlementSlug, versionSlug }]);
    },

    startCopy: (draftSlug, copy) =>
      store.setState((state) => ({
        ...state,
        copies: new Map(state.copies).set(draftSlug, copy),
      })),

    settleWrite: (versionSlug, entitlementSlug, written) =>
      store.setState((state) => ({
        ...state,
        copies: withoutUnmarked(state.copies, versionSlug, entitlementSlug),
        edits: written
          ? withoutHeld(state.edits, [written], sameEdit)
          : state.edits,
      })),

    setEdit: ({ loaded, value, ...cell }) =>
      updateCell(cell.versionSlug, cell.entitlementSlug, (cells) => {
        const before = cells.get(cell.entitlementSlug)?.before ?? loaded;
        if (sameMatrixValue(before, value)) {
          cells.delete(cell.entitlementSlug);
        } else {
          cells.set(cell.entitlementSlug, { ...cell, after: value, before });
        }
      }),

    setNote: (input) => updateNotes((notes) => setNoteIn(notes, input)),
  };

  return { actions, store };
}

export type LicenseMatrixBufferStore = ReturnType<
  typeof createLicenseMatrixBufferStore
>;
