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

/** The value a row's grant gives it in one version, its note aside. */
export const cellOf = (
  grants: MatrixGrantIndex,
  row: MatrixRow,
  versionSlug: string,
): MatrixGrantCell =>
  matrixCellValue(row.entitlement, grants.get(versionSlug)?.get(row.slug));

/** What a row reads in one version: its grant's value, or "to decide" when its note says so. */
export const shownCellOf = (
  grants: MatrixGrantIndex,
  notes: MatrixNoteIndex | undefined,
  row: MatrixRow,
  versionSlug: string,
): MatrixCellValue =>
  shownCell(
    cellOf(grants, row, versionSlug),
    noteOf(notes, versionSlug, row.slug),
  );

/**
 * Whether a row reads differently in the versions shown, a cell to decide
 * being a value of its own. A combined entitlement never does: no version
 * grants it. A note's text is no difference.
 */
export function rowDiffers(
  grants: MatrixGrantIndex,
  row: MatrixRow,
  versionSlugs: readonly string[],
  notes?: MatrixNoteIndex,
): boolean {
  if (isCombinedEntitlement(row.entitlement)) return false;
  const keys = new Set(
    versionSlugs.map((slug) =>
      matrixCellKey(shownCellOf(grants, notes, row, slug)),
    ),
  );
  return keys.size > 1;
}

/** Only the rows that differ between the versions shown, and the groups left with any. */
export function keepDifferences(
  groups: readonly MatrixRowGroup[],
  grants: MatrixGrantIndex,
  versionSlugs: readonly string[],
  notes?: MatrixNoteIndex,
): MatrixRowGroup[] {
  return groups
    .map((group) => ({
      ...group,
      rows: group.rows.filter((row) =>
        rowDiffers(grants, row, versionSlugs, notes),
      ),
    }))
    .filter((group) => group.rows.length > 0);
}
