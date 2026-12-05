import { useQueries, useSuspenseQuery } from '@tanstack/react-query';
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
  indexMatrixGrants,
  keepDifferences,
  type MatrixGrantIndex,
  type MatrixRowGroup,
} from '../utils/license-matrix-rows.utils';
import {
  indexMatrixNotes,
  type MatrixNoteIndex,
} from '../utils/license-matrix-notes.utils';

/** The published add-ons that grant an entitlement on a family, by family key then slug. */
export type MatrixAddonIndex = ReadonlyMap<
  string,
  ReadonlyMap<string, MatrixAddonGrant[]>
>;

export type LicenseMatrixView = {
  /** What add-ons grant per family; absent where they cannot be read. */
  addons: MatrixAddonIndex | undefined;
  columns: MatrixColumn[];
  families: MatrixFamily[];
  grants: MatrixGrantIndex;
  groups: MatrixRowGroup[];
  /** The notes of every version's cells, as loaded. */
  notes: MatrixNoteIndex;
  /** Every row before "differences only", for the counts of the toolbar. */
  rowCount: number;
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

/**
 * The matrix of the catalogue: the reads the list already has (versions with
 * their instances, families, entitlements), what every version grants, and,
 * where billing is on, what add-ons grant per family, read once per family
 * shown and never per cell.
 */
export function useLicenseMatrix(search: MatrixSearch): LicenseMatrixView {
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
  const grants = useMemo(
    () => indexMatrixGrants(versionGrants),
    [versionGrants],
  );
  const notes = useMemo(() => indexMatrixNotes(versionGrants), [versionGrants]);
  const allGroups = useMemo(
    () => buildMatrixRowGroups(entitlementList?.items ?? [], search.q),
    [entitlementList, search.q],
  );
  const groups = useMemo(
    () =>
      search.diff
        ? keepDifferences(
            allGroups,
            grants,
            columns.map((column) => column.license.slug ?? ''),
            notes,
          )
        : allGroups,
    [allGroups, columns, grants, notes, search.diff],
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
    families,
    grants,
    groups,
    notes,
    rowCount: new Set(allGroups.flatMap((g) => g.rows.map((r) => r.slug))).size,
  };
}
