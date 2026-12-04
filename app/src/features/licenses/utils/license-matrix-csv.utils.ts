import Papa from 'papaparse';
import type { MatrixColumn } from './license-matrix-columns.utils';
import type { MatrixCellValue } from './license-matrix-cells.utils';
import {
  cellOf,
  type MatrixGrantIndex,
  type MatrixRowGroup,
} from './license-matrix-rows.utils';

type MatrixCsvLabels = {
  cell: (cell: MatrixCellValue) => string;
  column: (column: MatrixColumn) => string;
  entitlement: string;
  group: string;
  noGroup: string;
  slug: string;
};

/**
 * The matrix as shown, as saved: the rows and the columns on screen, the
 * groups folded or not, each cell in the words it is read in.
 */
export function buildMatrixCsv(
  columns: readonly MatrixColumn[],
  groups: readonly MatrixRowGroup[],
  grants: MatrixGrantIndex,
  labels: MatrixCsvLabels,
): string {
  const header = [
    labels.group,
    labels.entitlement,
    labels.slug,
    ...columns.map(labels.column),
  ];
  const rows = groups.flatMap((group) =>
    group.rows.map((row) => [
      group.name ?? labels.noGroup,
      row.entitlement.name,
      row.slug,
      ...columns.map((column) =>
        labels.cell(cellOf(grants, row, column.license.slug ?? '')),
      ),
    ]),
  );

  return Papa.unparse([header, ...rows]);
}
