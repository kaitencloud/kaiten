import Papa from 'papaparse';
import type { MatrixColumn } from './license-matrix-columns.utils';
import type { MatrixCellValue } from './license-matrix-cells.utils';
import { noteOf } from './license-matrix-notes.utils';
import {
  type MatrixCellContext,
  type MatrixRowGroup,
  readMatrixCell,
} from './license-matrix-rows.utils';

type MatrixCsvLabels = {
  cell: (cell: MatrixCellValue) => string;
  column: (column: MatrixColumn) => string;
  entitlement: string;
  group: string;
  noGroup: string;
  /** The heading of a column's notes. */
  note: (column: MatrixColumn) => string;
  slug: string;
  /** The heading of a column's "to decide", and what a cell to decide says there. */
  toDecide: (column: MatrixColumn) => string;
  toDecideMark: string;
};

/**
 * The matrix as shown, as saved: the rows and the columns on screen, the
 * groups folded or not, each cell in the words it is read in, a combined
 * entitlement as the total its saved sources make. Each version has three
 * columns: the value ("to decide" for a cell to decide), the note's text, and
 * whether the cell is to decide, so that a sheet can filter on it.
 */
export function buildMatrixCsv(
  columns: readonly MatrixColumn[],
  groups: readonly MatrixRowGroup[],
  context: MatrixCellContext,
  labels: MatrixCsvLabels,
): string {
  const header = [
    labels.group,
    labels.entitlement,
    labels.slug,
    ...columns.flatMap((column) => [
      labels.column(column),
      labels.note(column),
      labels.toDecide(column),
    ]),
  ];
  const rows = groups.flatMap((group) =>
    group.rows.map((row) => [
      group.name ?? labels.noGroup,
      row.entitlement.name,
      row.slug,
      ...columns.flatMap((column) => {
        const slug = column.license.slug ?? '';
        const note = noteOf(context.notes, slug, row.slug);
        return [
          labels.cell(readMatrixCell(context, row, slug)),
          note.note,
          note.toDecide ? labels.toDecideMark : '',
        ];
      }),
    ]),
  );

  return Papa.unparse([header, ...rows]);
}
