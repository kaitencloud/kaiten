import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { MatrixGrid } from '@/functionals/matrix-grid';
import type { MatrixAddonIndex } from '../../hooks/use-license-matrix';
import type { MatrixColumn } from '../../utils/license-matrix-columns.utils';
import { isIncluded } from '../../utils/license-matrix-cells.utils';
import {
  cellOf,
  combinedCellAt,
  type MatrixCellContext,
  type MatrixRow,
  type MatrixRowGroup,
  type MatrixUnsavedCells,
} from '../../utils/license-matrix-rows.utils';
import { isCombinedEntitlement } from '../../utils/license-matrix-cells.utils';
import { noteOf } from '../../utils/license-matrix-notes.utils';
import { LicenseMatrixEditableCell } from './license-matrix-editable-cell';
import { LicenseMatrixRowHead } from './license-matrix-row-head';

type LicenseMatrixGroupProps = {
  addons: MatrixAddonIndex | undefined;
  columns: MatrixColumn[];
  context: MatrixCellContext;
  group: MatrixRowGroup;
  onToggle: (groupKey: string) => void;
  open: boolean;
  /** Each row ends with an empty cell, under the "+" of the head. */
  trailingCell: boolean;
};

export const matrixColumnKey = (column: MatrixColumn) =>
  column.license.slug ?? '';

/**
 * One group of rows: its heading, which folds it and says how many of its
 * rows each column includes, then its rows while it is open.
 */
export function LicenseMatrixGroup({
  addons,
  columns,
  context,
  group,
  onToggle,
  open,
  trailingCell,
}: LicenseMatrixGroupProps) {
  const { t } = useTranslation();

  // As saved: a combined entitlement is included where its sources make a total.
  function renderCount(column: MatrixColumn) {
    const included = group.rows.filter((row) =>
      isIncluded(cellOf(context, row, matrixColumnKey(column))),
    ).length;

    return (
      <MatrixGrid.GroupCell key={matrixColumnKey(column)}>
        {t('Pages.Licenses.Matrix.groupIncluded', {
          included,
          total: group.rows.length,
        })}
      </MatrixGrid.GroupCell>
    );
  }

  function renderCell(row: MatrixRow, column: MatrixColumn) {
    const versionSlug = matrixColumnKey(column);
    // A combined entitlement's total follows the unsaved edits of its sources.
    const readCombined = isCombinedEntitlement(row.entitlement)
      ? (unsaved: MatrixUnsavedCells) =>
          combinedCellAt(context, row.entitlement, versionSlug, unsaved)
      : undefined;

    return (
      <MatrixGrid.Cell key={versionSlug}>
        <LicenseMatrixEditableCell
          addons={addons?.get(column.family.key)?.get(row.slug)}
          entitlement={row.entitlement}
          familyKey={column.family.key}
          lifecycleState={column.license.lifecycleState}
          loaded={cellOf(context, row, versionSlug)}
          loadedNote={noteOf(context.notes, versionSlug, row.slug)}
          readCombined={readCombined}
          versionSlug={versionSlug}
        />
      </MatrixGrid.Cell>
    );
  }

  function renderRow(row: MatrixRow) {
    return (
      <MatrixGrid.Row key={row.slug}>
        <MatrixGrid.RowHead>
          <LicenseMatrixRowHead row={row} />
        </MatrixGrid.RowHead>
        {columns.map((column) => renderCell(row, column))}
        {trailingCell ? <MatrixGrid.Cell>{null}</MatrixGrid.Cell> : null}
      </MatrixGrid.Row>
    );
  }

  return (
    <Fragment>
      <MatrixGrid.Row>
        <MatrixGrid.GroupToggle
          onToggle={() => onToggle(group.key)}
          open={open}
          span="column"
        >
          {t('Pages.Licenses.Matrix.group', {
            count: group.rows.length,
            name: group.name ?? t('Pages.Licenses.Matrix.noGroup'),
          })}
        </MatrixGrid.GroupToggle>
        {columns.map(renderCount)}
        {trailingCell ? <MatrixGrid.GroupCell /> : null}
      </MatrixGrid.Row>
      {open ? group.rows.map(renderRow) : null}
    </Fragment>
  );
}
