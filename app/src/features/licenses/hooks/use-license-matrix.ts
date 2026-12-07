import {
  type UseQueryResult,
  useQueries,
  useSuspenseQuery,
} from '@tanstack/react-query';
import { useStore } from '@tanstack/react-store';
import { useCallback, useMemo } from 'react';
import { useBillingCapabilities } from '@/domains/billing';
import {
  entitlementsQueryOptions,
  licenseFamiliesQueryOptions,
  licenseMatrixAddonGrantsQueryOptions,
  licenseMatrixQueryOptions,
  licensesWithInstancesQueryOptions,
  type MatrixAddonGrantsAnswer,
} from '../queries';
import type { MatrixSearch } from '../schemas/license-matrix-search.schema';
import {
  indexMatrixAddons,
  type MatrixAddonIndex,
} from '../utils/license-matrix-addons.utils';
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

export type { MatrixAddonIndex } from '../utils/license-matrix-addons.utils';

export type LicenseMatrixView = {
  /** What add-ons grant per family; absent where they cannot be read. */
  addons: MatrixAddonIndex | undefined;
  /**
   * The add-on reads that failed: the names of their families, whose cells
   * say nothing of add-ons, and what reads them again.
   */
  addonFailures: { families: string[]; retry: () => void };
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

/** The families of the columns shown, each once, in the order of the columns. */
function familiesShown(columns: readonly MatrixColumn[]) {
  const byKey = new Map<string, MatrixFamily>();
  for (const column of columns) {
    if (!byKey.has(column.family.key))
      byKey.set(column.family.key, column.family);
  }
  return [...byKey.values()];
}

type MatrixAddons = {
  failures: LicenseMatrixView['addonFailures'];
  index: MatrixAddonIndex | undefined;
};

const NO_ADDONS: MatrixAddons = {
  failures: { families: [], retry: () => {} },
  index: undefined,
};

/**
 * What add-ons grant on the families shown, where billing is on: one read per
 * family, keyed by the family and made through its first version, so that
 * another version picked, or every version shown, reads nothing again. The
 * index is rebuilt only when a read answers or the families shown change,
 * never on an edit.
 */
function useMatrixAddons(
  columns: readonly MatrixColumn[],
  hasBilling: boolean,
): MatrixAddons {
  const shown = useMemo(() => familiesShown(columns), [columns]);
  const combine = useCallback(
    (reads: UseQueryResult<MatrixAddonGrantsAnswer>[]) => {
      const { failed, index } = indexMatrixAddons(
        shown.map((family) => family.key),
        reads,
      );
      const failedKeys = new Set(failed);
      return {
        failures: {
          families: shown
            .filter((family) => failedKeys.has(family.key))
            .map((family) => family.name),
          retry: () => {
            for (const read of reads) if (read.isError) void read.refetch();
          },
        },
        index,
      };
    },
    [shown],
  );
  const addons = useQueries({
    queries: shown.map((family) => ({
      ...licenseMatrixAddonGrantsQueryOptions({
        key: family.key,
        versionSlug: family.versions[0]?.slug ?? '',
      }),
      enabled: hasBilling,
    })),
    combine,
  });
  return hasBilling ? addons : NO_ADDONS;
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

  const addons = useMatrixAddons(columns, hasBilling);
  return {
    addonFailures: addons.failures,
    addons: addons.index,
    columns,
    context,
    families,
    groups,
    rowCount: new Set(allGroups.flatMap((g) => g.rows.map((r) => r.slug))).size,
    savedGroups,
  };
}
