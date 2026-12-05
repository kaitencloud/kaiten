import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { MatrixGrid } from '@/functionals/matrix-grid';
import type { MatrixAddonIndex } from '../../hooks/use-license-matrix';
import type { MatrixColumn } from '../../utils/license-matrix-columns.utils';
import { isIncluded } from '../../utils/license-matrix-cells.utils';
import {
  cellOf,
  type MatrixGrantIndex,
  type MatrixRow,
  type MatrixRowGroup,
} from '../../utils/license-matrix-rows.utils';
import {
  type MatrixNoteIndex,
  noteOf,
} from '../../utils/license-matrix-notes.utils';
import { LicenseMatrixEditableCell } from './license-matrix-editable-cell';
import { LicenseMatrixRowHead } from './license-matrix-row-head';

type LicenseMatrixGroupProps = {
  addons: MatrixAddonIndex | undefined;
  columns: MatrixColumn[];
  grants: MatrixGrantIndex;
  group: MatrixRowGroup;
  notes: MatrixNoteIndex;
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
  grants,
  group,
  notes,
  onToggle,
  open,
  trailingCell,
}: LicenseMatrixGroupProps) {
  const { t } = useTranslation();

  function renderCount(column: MatrixColumn) {
    const included = group.rows.filter((row) =>
      isIncluded(cellOf(grants, row, matrixColumnKey(column))),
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
    return (
      <MatrixGrid.Cell key={matrixColumnKey(column)}>
        <LicenseMatrixEditableCell
          addons={addons?.get(column.family.key)?.get(row.slug)}
          entitlement={row.entitlement}
          familyKey={column.family.key}
          lifecycleState={column.license.lifecycleState}
          loaded={cellOf(grants, row, matrixColumnKey(column))}
          loadedNote={noteOf(notes, matrixColumnKey(column), row.slug)}
          versionSlug={matrixColumnKey(column)}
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
