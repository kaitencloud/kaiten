import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import { getSessionIdentity } from '@/lib/session-identity';
import {
  type ChoosableColumn,
  differsFromDefaults,
  isColumnShown,
} from '../../logic/column-chooser';
import {
  type ColumnChoice,
  columnChoiceId,
  migrateLegacyColumnChoice,
  writeColumnChoice,
} from '@/lib/column-choice-store';
import { useColumnChoice } from '../../logic/use-column-choice';

export type ColumnChooserContextValue = {
  /** What the person chose, in both directions: some ids may name no column of the table. */
  choice: ColumnChoice;
  /** The columns the table lets the person hide, as its `DataTable` reports them. */
  columns: readonly ChoosableColumn[];
  /** Whether the columns that show differ from the defaults of the table: what Reset would change. */
  customized: boolean;
  isColumnShown: (column: ChoosableColumn) => boolean;
  /** Called by the `DataTable` inside, whenever its choosable columns change. */
  registerColumns: (columns: readonly ChoosableColumn[]) => void;
  /** Back to the defaults: the columns hidden by default hide again, and the record is removed. */
  reset: () => void;
  setColumnVisible: (id: string, visible: boolean) => void;
};

const ColumnChooserContext = createContext<ColumnChooserContextValue | null>(
  null,
);

/** The chooser of the layout around a table, or null when it has none. */
export function useColumnChooser(): ColumnChooserContextValue | null {
  return useContext(ColumnChooserContext);
}

const sameColumns = (
  left: readonly ChoosableColumn[],
  right: readonly ChoosableColumn[],
) =>
  left.length === right.length &&
  left.every(
    (column, index) =>
      column.id === right[index]?.id &&
      column.label === right[index]?.label &&
      column.hiddenByDefault === right[index]?.hiddenByDefault,
  );

type ColumnChooserProviderProps = PropsWithChildren<{
  /** Names the table in the stored choice: `instances`, `deployment-zones`. */
  tableId: string;
}>;

/**
 * Holds which columns of one table the person chose to show or hide, read from this
 * browser (`@/lib/column-choice-store`) and written back on each change, for
 * the organization signed in. The `DataTable` inside reports its columns and
 * applies the choice; the Columns button lists them.
 */
export function ColumnChooserProvider({
  tableId,
  children,
}: ColumnChooserProviderProps) {
  const organizationId = getSessionIdentity()?.organizationId ?? '';
  // What was kept before the collection is carried into it before the first read.
  migrateLegacyColumnChoice(organizationId, tableId);
  const id = columnChoiceId(organizationId, tableId);
  const choice = useColumnChoice(id);
  const [columns, setColumns] = useState<readonly ChoosableColumn[]>([]);

  const registerColumns = useCallback(
    (next: readonly ChoosableColumn[]) =>
      setColumns((current) => (sameColumns(current, next) ? current : next)),
    [],
  );

  const setColumnVisible = useCallback(
    (columnId: string, visible: boolean) => {
      const others = (ids: readonly string[]) =>
        ids.filter((candidate) => candidate !== columnId);

      writeColumnChoice(id, {
        hidden: visible
          ? others(choice.hidden)
          : [...others(choice.hidden), columnId],
        shown: visible
          ? [...others(choice.shown), columnId]
          : others(choice.shown),
      });
    },
    [choice, id],
  );

  const reset = useCallback(
    () => writeColumnChoice(id, { hidden: [], shown: [] }),
    [id],
  );

  const value = useMemo<ColumnChooserContextValue>(
    () => ({
      choice,
      columns,
      customized: differsFromDefaults(columns, choice),
      isColumnShown: (column) => isColumnShown(column, choice),
      registerColumns,
      reset,
      setColumnVisible,
    }),
    [choice, columns, registerColumns, reset, setColumnVisible],
  );

  return (
    <ColumnChooserContext.Provider value={value}>
      {children}
    </ColumnChooserContext.Provider>
  );
}
