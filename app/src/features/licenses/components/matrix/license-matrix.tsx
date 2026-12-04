import type { TFunction } from 'i18next';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { saveBlob } from '@/lib/download-blob';
import {
  type LicenseMatrixView,
  useLicenseMatrix,
} from '../../hooks/use-license-matrix';
import { useLicenseMatrixBuffer } from '../../hooks/use-license-matrix-buffer';
import { useLicenseMatrixSearch } from '../../hooks/use-license-matrix-search';
import {
  type LicensesPageSearch,
  type MatrixSearch,
  readMatrixSearch,
} from '../../schemas/license-matrix-search.schema';
import { isFamilyShown } from '../../utils/license-matrix-columns.utils';
import type { MatrixCellValue } from '../../utils/license-matrix-cells.utils';
import { buildMatrixCsv } from '../../utils/license-matrix-csv.utils';
import { LicenseMatrixChangesBar } from './license-matrix-changes-bar';
import { LicenseMatrixDiscardDialog } from './license-matrix-discard-dialog';
import { LicenseMatrixEditingProvider } from './license-matrix-editing-context';
import { LicenseMatrixGrid } from './license-matrix-grid';
import { LicenseMatrixToolbar } from './license-matrix-toolbar';
import { useMatrixCellLabel } from './use-matrix-cell-label';

/** What the body of the grid says when no row is left, and why. */
function emptyMessage(
  t: TFunction,
  view: LicenseMatrixView,
  matrix: MatrixSearch,
) {
  if (view.columns.length === 0) return t('Pages.Licenses.Matrix.noColumn');
  if (matrix.q) return t('Pages.Licenses.Matrix.noMatch', { q: matrix.q });
  if (matrix.diff && view.rowCount > 0) {
    return t('Pages.Licenses.Matrix.noDifference');
  }
  return t('Pages.Licenses.Matrix.noEntitlement');
}

/** Saves the rows and the columns shown as a CSV, each cell in words. */
function exportCsv(
  t: TFunction,
  view: LicenseMatrixView,
  cellLabel: (cell: MatrixCellValue) => string,
) {
  const csv = buildMatrixCsv(view.columns, view.groups, view.grants, {
    cell: cellLabel,
    column: (column) =>
      t('Pages.Licenses.Matrix.Csv.column', {
        name: column.family.name,
        number: column.license.version,
      }),
    entitlement: t('Pages.Licenses.Matrix.Csv.entitlement'),
    group: t('Pages.Licenses.Matrix.Csv.group'),
    noGroup: t('Pages.Licenses.Matrix.noGroup'),
    slug: t('Pages.Licenses.Matrix.Csv.slug'),
  });
  const stamp = new Date().toISOString().slice(0, 10);
  saveBlob(
    new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
    `licenses-matrix-${stamp}.csv`,
  );
}

/**
 * The Matrix tab of the Licenses page: every licence side by side, entitlement
 * by entitlement. What it shows is in the URL, so that a link gives the same
 * comparison to whoever opens it.
 *
 * A cell the session may edit opens its editor; what is changed waits in the
 * buffer (`useLicenseMatrixBuffer`), which lives as long as the tab and so
 * outlasts a new read and a change of the URL, and is never put in it. The
 * guard asks before a navigation or "Discard" drops it.
 */
export function LicenseMatrix({ search }: { search: LicensesPageSearch }) {
  const { t } = useTranslation();
  const matrix = useMemo(() => readMatrixSearch(search), [search]);
  const view = useLicenseMatrix(matrix);
  const buffer = useLicenseMatrixBuffer();
  const { guard } = buffer;
  const cellLabel = useMatrixCellLabel();
  const shownFamilies = new Set(
    view.families
      .filter((family) => isFamilyShown(family, matrix))
      .map((family) => family.key),
  );
  const write = useLicenseMatrixSearch(matrix, view.families, shownFamilies);
  const shownRows = new Set(
    view.groups.flatMap((group) => group.rows.map((row) => row.slug)),
  ).size;

  function discardAll() {
    guard.run(buffer.actions.discardAll);
  }

  return (
    <LicenseMatrixEditingProvider value={buffer.editing}>
      <div className="flex h-full min-h-0 flex-col gap-4 pt-6">
        <LicenseMatrixToolbar
          columnCount={view.columns.length}
          diff={matrix.diff}
          families={view.families}
          onDiffChange={write.setDiff}
          onExport={() => exportCsv(t, view, cellLabel)}
          onQueryChange={write.setQuery}
          onToggleFamily={write.toggleFamily}
          q={matrix.q}
          rowCount={shownRows}
          shownFamilies={shownFamilies}
        />
        <LicenseMatrixChangesBar
          count={buffer.count}
          onDiscard={discardAll}
          versionCount={buffer.versionCount}
        />
        <div className="min-h-0 flex-1">
          <LicenseMatrixGrid
            addons={view.addons}
            columns={view.columns}
            emptyMessage={emptyMessage(t, view, matrix)}
            grants={view.grants}
            groups={view.groups}
            onPickVersion={write.pickVersion}
            onToggleAllVersions={write.toggleAllVersions}
          />
        </div>
      </div>
      <LicenseMatrixDiscardDialog
        count={buffer.count}
        onCancel={guard.cancel}
        onConfirm={guard.confirm}
        open={guard.asking}
      />
    </LicenseMatrixEditingProvider>
  );
}
