import { Store } from '@tanstack/react-store';
import {
  type MatrixEditDestination,
  type MatrixEditValue,
  sameMatrixValue,
} from '../utils/license-matrix-edit.utils';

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

export type LicenseMatrixBufferStoreState = {
  edits: MatrixEditIndex;
};

/** What the cell editor sends: the edit, with the value the matrix shows as saved. */
export type SetMatrixEditInput = Omit<MatrixEdit, 'after' | 'before'> & {
  /** The value the matrix has loaded for the cell. */
  loaded: MatrixEditValue;
  value: MatrixEditValue;
};

export type LicenseMatrixBufferStoreActions = {
  /** Drops every edit: the toolbar's Discard, once confirmed. */
  discardAll: () => void;
  /** Drops the edits of one version: what a save does once the version reached its target. */
  discardVersion: (versionSlug: string) => void;
  /**
   * Moves the edits of a published version to the draft a save made from it,
   * which they are then written on: after a save that failed half-way, the
   * column shows that draft, and saving again completes it instead of opening
   * a second one.
   */
  moveToDraft: (fromVersionSlug: string, draftSlug: string) => void;
  /** Puts one cell back to what the matrix had loaded. */
  revert: (versionSlug: string, entitlementSlug: string) => void;
  /** Sets a cell. A value equal to what was loaded removes the edit. */
  setEdit: (input: SetMatrixEditInput) => void;
};

function withVersion(
  edits: MatrixEditIndex,
  versionSlug: string,
  update: (cells: Map<string, MatrixEdit>) => void,
): MatrixEditIndex {
  const cells = new Map(edits.get(versionSlug));
  update(cells);
  const next = new Map(edits);
  if (cells.size === 0) next.delete(versionSlug);
  else next.set(versionSlug, cells);
  return next;
}

/**
 * The matrix's buffer: every cell changed and not saved, keyed by version
 * slug and entitlement slug. Nothing is sent from here; the save reads it.
 * It lives as long as the matrix is mounted, so it outlasts a new read of the
 * matrix and a change of the URL (another version picked, differences only,
 * the search), and a cell keeps its edit while it is out of view.
 */
export function createLicenseMatrixBufferStore() {
  const store = new Store<LicenseMatrixBufferStoreState>({ edits: new Map() });
  const update = (change: (edits: MatrixEditIndex) => MatrixEditIndex) =>
    store.setState((state) => ({ ...state, edits: change(state.edits) }));

  const actions: LicenseMatrixBufferStoreActions = {
    discardAll: () => update(() => new Map()),

    discardVersion: (versionSlug) =>
      update((edits) =>
        withVersion(edits, versionSlug, (cells) => cells.clear()),
      ),

    moveToDraft: (fromVersionSlug, draftSlug) =>
      update((edits) => {
        const moved = edits.get(fromVersionSlug);
        if (!moved || fromVersionSlug === draftSlug) return edits;
        const cleared = withVersion(edits, fromVersionSlug, (cells) =>
          cells.clear(),
        );
        return withVersion(cleared, draftSlug, (cells) => {
          for (const [slug, edit] of moved) {
            cells.set(slug, {
              ...edit,
              destination: 'version',
              versionSlug: draftSlug,
            });
          }
        });
      }),

    revert: (versionSlug, entitlementSlug) =>
      update((edits) =>
        withVersion(edits, versionSlug, (cells) =>
          cells.delete(entitlementSlug),
        ),
      ),

    setEdit: ({ loaded, value, ...cell }) =>
      update((edits) =>
        withVersion(edits, cell.versionSlug, (cells) => {
          const before = cells.get(cell.entitlementSlug)?.before ?? loaded;
          if (sameMatrixValue(before, value)) {
            cells.delete(cell.entitlementSlug);
          } else {
            cells.set(cell.entitlementSlug, { ...cell, after: value, before });
          }
        }),
      ),
  };

  return { actions, store };
}

export type LicenseMatrixBufferStore = ReturnType<
  typeof createLicenseMatrixBufferStore
>;

// Selectors: what the matrix, and the review after it, read of the buffer.

/** The edit of one cell, if any. */
export const selectMatrixEdit = (
  state: LicenseMatrixBufferStoreState,
  versionSlug: string,
  entitlementSlug: string,
) => state.edits.get(versionSlug)?.get(entitlementSlug);

/** How many cells are changed and not saved. */
export const selectMatrixEditCount = (state: LicenseMatrixBufferStoreState) => {
  let count = 0;
  for (const cells of state.edits.values()) count += cells.size;
  return count;
};

/** How many versions have a cell changed. */
export const selectMatrixEditedVersionCount = (
  state: LicenseMatrixBufferStoreState,
) => state.edits.size;

/** Every edit, version by version, in the order they were first made. */
export const selectMatrixEdits = (
  state: LicenseMatrixBufferStoreState,
): MatrixEdit[] =>
  [...state.edits.values()].flatMap((cells) => [...cells.values()]);
