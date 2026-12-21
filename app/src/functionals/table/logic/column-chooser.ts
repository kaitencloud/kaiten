import type { RowData } from '@tanstack/react-table';
import type { ColumnDef } from '../types/data-table.types';
import type { ColumnChoice } from '@/lib/column-choice-store';

/** A column the person may hide, named as its header reads. */
export type ChoosableColumn = {
  id: string;
  label: string;
  /** Shown only once the person chooses it (`hiddenByDefault` of its meta). */
  hiddenByDefault: boolean;
};

// The title of a header built by `dataTableSortableHeader`: the header is a
// function, and the title it renders is what the column chooser lists.
const sortableHeaderTitles = new WeakMap<object, string>();

export function rememberHeaderTitle(header: object, title: unknown) {
  if (typeof title === 'string' && title.length > 0) {
    sortableHeaderTitles.set(header, title);
  }
}

/** The text a column's header reads, when it is one. */
export function columnLabelOf<TData extends RowData>(
  column: ColumnDef<TData>,
): string | undefined {
  const { header } = column;
  if (typeof header === 'string') {
    return header.length > 0 ? header : undefined;
  }
  if (typeof header === 'function') {
    return sortableHeaderTitles.get(header);
  }

  return undefined;
}

// The id TanStack Table gives a column: its `id`, else its `accessorKey` with
// dots made underscores, else its header when that is a string.
function columnIdOf<TData extends RowData>(
  column: ColumnDef<TData>,
): string | undefined {
  const { accessorKey, id } = column as {
    accessorKey?: unknown;
    id?: string;
  };
  if (id) {
    return id;
  }
  if (accessorKey !== undefined) {
    return String(accessorKey).replaceAll('.', '_');
  }

  return typeof column.header === 'string' ? column.header : undefined;
}

/**
 * The columns a person may hide, in the table's order: every column with a
 * header text, except the row's identity (`linkColumnId`, the column that
 * carries the row's link) and the columns that set `enableHiding: false` (the
 * row actions). A column group is never listed.
 */
export function getChoosableColumns<TData extends RowData>(
  columns: readonly ColumnDef<TData>[],
  linkColumnId: string,
): ChoosableColumn[] {
  const choosable: ChoosableColumn[] = [];

  for (const column of columns) {
    if ('columns' in column && column.columns) {
      continue;
    }
    if (column.enableHiding === false) {
      continue;
    }
    const id = columnIdOf(column);
    if (!id || id === linkColumnId) {
      continue;
    }
    const label = columnLabelOf(column);
    if (label) {
      choosable.push({
        hiddenByDefault: Boolean(
          (column.meta as { hiddenByDefault?: boolean } | undefined)
            ?.hiddenByDefault,
        ),
        id,
        label,
      });
    }
  }

  return choosable;
}

/**
 * Whether a column shows: what the person chose for it if they did, else its
 * default.
 */
export function isColumnShown(
  column: ChoosableColumn,
  choice: ColumnChoice,
): boolean {
  if (choice.shown.includes(column.id)) {
    return true;
  }
  if (choice.hidden.includes(column.id)) {
    return false;
  }

  return !column.hiddenByDefault;
}

/**
 * The visibility state of the table for a choice: only the ids of choosable
 * columns count, so a stored id the table no longer has, or one of a column that
 * cannot be hidden, changes nothing, and a column the table gains takes its default.
 */
export function columnVisibilityOf(
  choosable: readonly ChoosableColumn[],
  choice: ColumnChoice,
): Record<string, boolean> {
  const visibility: Record<string, boolean> = {};

  for (const column of choosable) {
    if (!isColumnShown(column, choice)) {
      visibility[column.id] = false;
    }
  }

  return visibility;
}

/** Whether the visibility of the columns is other than their defaults: what the Columns button says. */
export function differsFromDefaults(
  choosable: readonly ChoosableColumn[],
  choice: ColumnChoice,
): boolean {
  return choosable.some(
    (column) => isColumnShown(column, choice) === column.hiddenByDefault,
  );
}
