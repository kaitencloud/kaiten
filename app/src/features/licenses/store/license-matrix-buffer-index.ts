/**
 * The two indexes of the matrix's buffer, its grant edits and its note edits,
 * are kept by version slug, then by entitlement slug. What changes them alike
 * is here; what an edit is, and when two are the same, is each one's own.
 */

type CellIndex<T> = ReadonlyMap<string, ReadonlyMap<string, T>>;

type Cell = { entitlementSlug: string; versionSlug: string };

/** Whether two edits of a cell are one: the same value, from the same start. */
export type SameEdit<T> = (a: T, b: T) => boolean;

/** An index with one version's map changed; a version left empty goes. */
export function withVersionCells<T>(
  index: CellIndex<T>,
  versionSlug: string,
  update: (cells: Map<string, T>) => void,
): CellIndex<T> {
  const cells = new Map(index.get(versionSlug));
  update(cells);
  const next = new Map(index);
  if (cells.size === 0) next.delete(versionSlug);
  else next.set(versionSlug, cells);
  return next;
}

/**
 * The index without the edits a save carried: each goes only while its cell
 * still holds it as the save read it. One set since, from the grid or any
 * other way, is the person's latest word on that cell, and stays.
 */
export function withoutHeld<T extends Cell>(
  index: CellIndex<T>,
  edits: readonly T[],
  same: SameEdit<T>,
): CellIndex<T> {
  let next = index;
  for (const edit of edits) {
    const held = next.get(edit.versionSlug)?.get(edit.entitlementSlug);
    if (held === undefined || !same(held, edit)) continue;
    next = withVersionCells(next, edit.versionSlug, (cells) =>
      cells.delete(edit.entitlementSlug),
    );
  }
  return next;
}

/**
 * The edits a save carried, moved to the version it writes: they go as
 * `withoutHeld` drops them, and each of `restated` is set on `toVersionSlug`
 * where that cell holds no edit. A cell given an edit since keeps it: it is
 * what the person wants that cell to be, and the next save writes it.
 */
export function restateHeldIn<T extends Cell>(
  index: CellIndex<T>,
  carried: readonly T[],
  toVersionSlug: string,
  restated: readonly T[],
  same: SameEdit<T>,
): CellIndex<T> {
  return withVersionCells(
    withoutHeld(index, carried, same),
    toVersionSlug,
    (cells) => {
      for (const edit of restated) {
        if (!cells.has(edit.entitlementSlug)) {
          cells.set(edit.entitlementSlug, edit);
        }
      }
    },
  );
}
