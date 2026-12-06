import { useQueries, useSuspenseQuery } from '@tanstack/react-query';
import { useStore } from '@tanstack/react-store';
import { useMemo } from 'react';
import { useBillingCapabilities } from '@/domains/billing';
import {
  entitlementsQueryOptions,
  licenseFamiliesQueryOptions,
  licenseMatrixAddonGrantsQueryOptions,
  licenseMatrixQueryOptions,
  licensesWithInstancesQueryOptions,
  type MatrixAddonGrant,
} from '../queries';
import type { MatrixSearch } from '../schemas/license-matrix-search.schema';
import {
  buildMatrixColumns,
  buildMatrixFamilies,
  type MatrixColumn,
  type MatrixFamily,
} from '../utils/license-matrix-columns.utils';
import {
  buildMatrixRowGroups,
  indexMatrixCatalogue,
  indexMatrixGrants,
  matrixDifferences,
  type MatrixCellContext,
  type MatrixRowGroup,
  type MatrixUnsavedCells,
} from '../utils/license-matrix-rows.utils';
import { indexMatrixNotes } from '../utils/license-matrix-notes.utils';
import type { LicenseMatrixBuffer } from './use-license-matrix-buffer';

/** The published add-ons that grant an entitlement on a family, by family key then slug. */
export type MatrixAddonIndex = ReadonlyMap<
  string,
  ReadonlyMap<string, MatrixAddonGrant[]>
>;

export type LicenseMatrixView = {
  /** What add-ons grant per family; absent where they cannot be read. */
  addons: MatrixAddonIndex | undefined;
  columns: MatrixColumn[];
  /** What the cells are read from: the grants and the notes as loaded, and the catalogue. */
  context: MatrixCellContext;
  families: MatrixFamily[];
  groups: MatrixRowGroup[];
  /** Every row before "differences only", for the counts of the toolbar. */
  rowCount: number;
  /**
   * The groups the CSV writes: with "differences only", the rows that differ
   * as saved, since the CSV writes the saved values; otherwise every row.
   */
  savedGroups: MatrixRowGroup[];
};

function indexAddons(
  families: readonly string[],
  answers: ReadonlyArray<{
    data?: { readable: boolean; grants?: MatrixAddonGrant[] };
  }>,
): MatrixAddonIndex | undefined {
  if (answers.some((answer) => answer.data && !answer.data.readable)) {
    return undefined;
  }
  const index = new Map<string, Map<string, MatrixAddonGrant[]>>();
  answers.forEach((answer, position) => {
    const bySlug = new Map<string, MatrixAddonGrant[]>();
    for (const grant of answer.data?.grants ?? []) {
      if (grant.lifecycleState !== 'PUBLISHED') continue;
      bySlug.set(grant.entitlementSlug, [
        ...(bySlug.get(grant.entitlementSlug) ?? []),
        grant,
      ]);
    }
    index.set(families[position]!, bySlug);
  });
  return index;
}

const sameUnsaved = (
  a: MatrixUnsavedCells | undefined,
  b: MatrixUnsavedCells | undefined,
) => a?.edits === b?.edits && a?.notes === b?.notes;

const versionSlugsOf = (columns: readonly MatrixColumn[]) =>
  columns.map((column) => column.license.slug ?? '');

/**
 * "Differences only": the rows whose cells read differently in the versions
 * shown, each cell as it shows now (the unsaved edit on top of what is saved),
 * and every row with an unsaved edit in a version shown, so that a row never
 * leaves the screen while it is being edited. Once saved, the buffer is empty
 * and the saved values decide.
 */
function useShownGroups(
  allGroups: MatrixRowGroup[],
  columns: MatrixColumn[],
  context: MatrixCellContext,
  diff: boolean,
  buffer: Pick<LicenseMatrixBuffer, 'store'>,
) {
  // Read only while "differences only" is on: otherwise an edit draws its
  // cell alone, not the whole grid.
  const unsaved = useStore(
    buffer.store,
    (state): MatrixUnsavedCells | undefined =>
      diff ? { edits: state.edits, notes: state.notes } : undefined,
    sameUnsaved,
  );

  return useMemo(
    () =>
      diff
        ? matrixDifferences(
            allGroups,
            versionSlugsOf(columns),
            context,
            unsaved,
          )
        : allGroups,
    [allGroups, columns, context, diff, unsaved],
  );
}

/**
 * The matrix of the catalogue: the reads the list already has (versions with
 * their instances, families, entitlements), what every version grants, and,
 * where billing is on, what add-ons grant per family, read once per family
 * shown and never per cell. `buffer` holds the unsaved edits, which
 * "differences only" compares with the rest.
 */
export function useLicenseMatrix(
  search: MatrixSearch,
  buffer: Pick<LicenseMatrixBuffer, 'aiAvailable' | 'store'>,
): LicenseMatrixView {
  const { data: licenses } = useSuspenseQuery(
    licensesWithInstancesQueryOptions,
  );
  const { data: familyList } = useSuspenseQuery(licenseFamiliesQueryOptions);
  const { data: entitlementList } = useSuspenseQuery(entitlementsQueryOptions);
  const { data: versionGrants } = useSuspenseQuery(licenseMatrixQueryOptions);
  const { isEnabled: hasBilling } = useBillingCapabilities();

  const families = useMemo(
    () => buildMatrixFamilies(licenses ?? [], familyList?.items ?? []),
    [licenses, familyList],
  );
  const columns = useMemo(
    () => buildMatrixColumns(families, search),
    [families, search],
  );
  const context = useMemo(
    (): MatrixCellContext => ({
      aiAvailable: buffer.aiAvailable,
      catalogue: indexMatrixCatalogue(entitlementList?.items ?? []),
      grants: indexMatrixGrants(versionGrants),
      notes: indexMatrixNotes(versionGrants),
    }),
    [buffer.aiAvailable, entitlementList, versionGrants],
  );
  const allGroups = useMemo(
    () => buildMatrixRowGroups(entitlementList?.items ?? [], search.q),
    [entitlementList, search.q],
  );
  const groups = useShownGroups(
    allGroups,
    columns,
    context,
    search.diff,
    buffer,
  );
  const savedGroups = useMemo(
    () =>
      search.diff
        ? matrixDifferences(allGroups, versionSlugsOf(columns), context)
        : allGroups,
    [allGroups, columns, context, search.diff],
  );

  // One read per family shown, of the version its first column shows: an add-on
  // is compatible with a family, so every version of it reads the same.
  const shown = [...new Map(columns.map((c) => [c.family.key, c])).values()];
  const addonAnswers = useQueries({
    queries: shown.map((column) => ({
      ...licenseMatrixAddonGrantsQueryOptions(column.license.slug ?? ''),
      enabled: hasBilling,
    })),
  });
  const addons = hasBilling
    ? indexAddons(
        shown.map((column) => column.family.key),
        addonAnswers,
      )
    : undefined;

  return {
    addons,
    columns,
    context,
    families,
    groups,
    rowCount: new Set(allGroups.flatMap((g) => g.rows.map((r) => r.slug))).size,
    savedGroups,
  };
}
