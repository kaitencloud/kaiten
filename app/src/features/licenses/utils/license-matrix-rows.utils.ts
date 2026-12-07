import type { Entitlement } from '@/api-client';
import type {
  MatrixGrant,
  MatrixVersionGrants,
} from '../queries/license-matrix-query-options';
import {
  isCombinedEntitlement,
  matrixCellKey,
  matrixCellValue,
  type MatrixCellValue,
  type MatrixGrantCell,
} from './license-matrix-cells.utils';
import {
  combinedCellOf,
  thresholdOfGrant,
  thresholdOfValue,
} from './license-matrix-combined.utils';
import {
  type MatrixNote,
  type MatrixNoteIndex,
  noteOf,
  shownCell,
} from './license-matrix-notes.utils';

/** One row: an entitlement of the catalogue. */
export type MatrixRow = {
  entitlement: Entitlement;
  /** How many groups the entitlement is in: above one, it is repeated under each. */
  groupCount: number;
  slug: string;
};

/** A group of rows: an entitlement group, or the entitlements in none. */
export type MatrixRowGroup = {
  key: string;
  /** Undefined for the entitlements in no group, listed last. */
  name: string | undefined;
  rows: MatrixRow[];
};

/** What every version grants, by version slug, then by entitlement slug. */
export type MatrixGrantIndex = ReadonlyMap<
  string,
  ReadonlyMap<string, MatrixGrant>
>;

export function indexMatrixGrants(
  versions: readonly MatrixVersionGrants[],
): MatrixGrantIndex {
  return new Map(
    versions.map((version) => [
      version.slug,
      new Map(
        version.entitlements.map((grant) => [grant.entitlementSlug, grant]),
      ),
    ]),
  );
}

/** The catalogue by entitlement slug: what a combined entitlement's sources are read from. */
export function indexMatrixCatalogue(
  entitlements: readonly Entitlement[],
): ReadonlyMap<string, Entitlement> {
  return new Map(
    entitlements.flatMap((entitlement) =>
      entitlement.slug ? [[entitlement.slug, entitlement] as const] : [],
    ),
  );
}

const NO_GROUP = '';

const byOrderThenName = (a: MatrixRow, b: MatrixRow) =>
  (a.entitlement.displayOrder ?? 0) - (b.entitlement.displayOrder ?? 0) ||
  a.entitlement.name.localeCompare(b.entitlement.name);

const matches = (entitlement: Entitlement, query: string) => {
  const needle = query.toLowerCase();
  return (
    entitlement.name.toLowerCase().includes(needle) ||
    (entitlement.slug ?? '').toLowerCase().includes(needle)
  );
};

/**
 * Every entitlement of the catalogue, those no version grants included,
 * grouped by entitlement group. A group has no order in the model, so groups
 * are sorted by name; inside one, rows follow `displayOrder`, then the name.
 * An entitlement in several groups is repeated under each; one in none goes
 * under a last heading.
 */
export function buildMatrixRowGroups(
  entitlements: readonly Entitlement[],
  query: string,
): MatrixRowGroup[] {
  const groups = new Map<string, MatrixRowGroup>();

  for (const entitlement of entitlements) {
    if (!entitlement.slug || (query && !matches(entitlement, query))) continue;
    const summaries = entitlement.entitlementGroups ?? [];
    const row = {
      entitlement,
      groupCount: summaries.length,
      slug: entitlement.slug,
    };
    const targets =
      summaries.length > 0
        ? summaries.map((group) => ({ key: group.slug, name: group.name }))
        : [{ key: NO_GROUP, name: undefined }];

    for (const target of targets) {
      const group = groups.get(target.key) ?? { ...target, rows: [] };
      group.rows.push(row);
      groups.set(target.key, group);
    }
  }

  return [...groups.values()]
    .map((group) => ({ ...group, rows: group.rows.sort(byOrderThenName) }))
    .sort((a, b) => {
      if (a.name === undefined) return 1;
      if (b.name === undefined) return -1;
      return a.name.localeCompare(b.name);
    });
}

/**
 * What the cells are read from: what every version grants and the notes of its
 * cells, as saved, the catalogue (a combined entitlement's sources), and
 * whether AI credits are offered (a credit pool hidden from the reader counts
 * for nothing in a sum).
 */
export type MatrixCellContext = {
  aiAvailable: boolean;
  catalogue: ReadonlyMap<string, Entitlement>;
  grants: MatrixGrantIndex;
  notes: MatrixNoteIndex;
};

/**
 * The unsaved edits of the cells, by version slug then entitlement slug: what
 * the buffer holds (its grant edits and its note edits), shown on top of what
 * is saved.
 */
export type MatrixUnsavedCells = {
  edits: ReadonlyMap<string, ReadonlyMap<string, { after: MatrixCellValue }>>;
  notes: ReadonlyMap<string, ReadonlyMap<string, { after: MatrixNote }>>;
};

/** Reads what a row shows in one version. */
export type MatrixCellReader = (
  row: MatrixRow,
  versionSlug: string,
) => MatrixCellValue;

/** The note a cell shows: its unsaved one, else the saved one. */
const noteAt = (
  context: MatrixCellContext,
  versionSlug: string,
  entitlementSlug: string,
  unsaved: MatrixUnsavedCells | undefined,
) =>
  unsaved?.notes.get(versionSlug)?.get(entitlementSlug)?.after ??
  noteOf(context.notes, versionSlug, entitlementSlug);

/**
 * A combined entitlement's cell in one version: the total of what the version
 * grants of its sources, each read as its cell shows it (an unsaved edit on
 * top of the saved grant; a source to decide has no grant).
 */
export function combinedCellAt(
  context: MatrixCellContext,
  entitlement: Entitlement,
  versionSlug: string,
  unsaved?: MatrixUnsavedCells,
) {
  const thresholdOf = (slug: string) => {
    if (noteAt(context, versionSlug, slug, unsaved).toDecide) return undefined;
    const edit = unsaved?.edits.get(versionSlug)?.get(slug);
    return edit
      ? thresholdOfValue(edit.after)
      : thresholdOfGrant(context.grants.get(versionSlug)?.get(slug));
  };
  return combinedCellOf(
    entitlement,
    context.catalogue,
    thresholdOf,
    context.aiAvailable,
  );
}

/**
 * The value of a row's grant in one version, as saved, its note aside: what
 * a cell's editor starts from. A combined entitlement's is its total.
 */
export const cellOf = (
  context: MatrixCellContext,
  row: MatrixRow,
  versionSlug: string,
): MatrixGrantCell =>
  isCombinedEntitlement(row.entitlement)
    ? combinedCellAt(context, row.entitlement, versionSlug)
    : matrixCellValue(
        row.entitlement,
        context.grants.get(versionSlug)?.get(row.slug),
      );

/**
 * What a row shows in one version, as the cell draws it: the saved grant with
 * the unsaved edit on top, and "to decide" when its note says so. Without
 * `unsaved`, what is saved.
 */
export function readMatrixCell(
  context: MatrixCellContext,
  row: MatrixRow,
  versionSlug: string,
  unsaved?: MatrixUnsavedCells,
): MatrixCellValue {
  if (isCombinedEntitlement(row.entitlement)) {
    return combinedCellAt(context, row.entitlement, versionSlug, unsaved);
  }
  const edit = unsaved?.edits.get(versionSlug)?.get(row.slug);
  return shownCell(
    edit?.after ?? cellOf(context, row, versionSlug),
    noteAt(context, versionSlug, row.slug, unsaved),
  );
}

/** The rows that hold an unsaved edit, of their grant or their note, in one of the versions shown. */
export function rowsWithUnsavedEdits(
  unsaved: MatrixUnsavedCells,
  versionSlugs: readonly string[],
): Set<string> {
  return new Set(
    versionSlugs.flatMap((slug) => [
      ...(unsaved.edits.get(slug)?.keys() ?? []),
      ...(unsaved.notes.get(slug)?.keys() ?? []),
    ]),
  );
}

/**
 * Whether a row reads differently in the versions shown, as `cellAt` reads
 * them: a cell to decide is a value of its own, a combined entitlement
 * compares its totals, and a note's text is no difference.
 */
export function rowDiffers(
  row: MatrixRow,
  versionSlugs: readonly string[],
  cellAt: MatrixCellReader,
): boolean {
  const keys = new Set(
    versionSlugs.map((slug) => matrixCellKey(cellAt(row, slug))),
  );
  return keys.size > 1;
}

/**
 * Only the rows that differ between the versions shown, as `cellAt` reads
 * them, and the groups left with any. A row in `kept` stays whatever it
 * reads: a row with an unsaved edit never leaves the screen while it is being
 * edited.
 */
export function keepDifferences(
  groups: readonly MatrixRowGroup[],
  versionSlugs: readonly string[],
  cellAt: MatrixCellReader,
  kept: ReadonlySet<string> = new Set(),
): MatrixRowGroup[] {
  return groups
    .map((group) => ({
      ...group,
      rows: group.rows.filter(
        (row) => kept.has(row.slug) || rowDiffers(row, versionSlugs, cellAt),
      ),
    }))
    .filter((group) => group.rows.length > 0);
}

/**
 * "Differences only" over the cells of a context: the rows that differ, each
 * cell read as it shows with `unsaved` on top, and every row holding an
 * unsaved edit in a version shown. Without `unsaved`, the rows that differ as
 * saved: what the CSV writes, since it writes the saved values.
 */
export function matrixDifferences(
  groups: readonly MatrixRowGroup[],
  versionSlugs: readonly string[],
  context: MatrixCellContext,
  unsaved?: MatrixUnsavedCells,
): MatrixRowGroup[] {
  return keepDifferences(
    groups,
    versionSlugs,
    (row, slug) => readMatrixCell(context, row, slug, unsaved),
    unsaved ? rowsWithUnsavedEdits(unsaved, versionSlugs) : undefined,
  );
}
