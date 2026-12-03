import { ChevronDown } from 'lucide-react';
import { createContext, type ReactNode, useContext } from 'react';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

// Borders are drawn by the cells: a collapsed border does not travel with a
// sticky cell. The first column and the head stay put while the grid scrolls.
const CELL =
  'border-r border-b border-border bg-card p-0 align-top last:border-r-0';
const FIRST_COLUMN = 'sticky left-0 w-62 min-w-62 max-w-62 whitespace-normal';
const ROW = 'border-0 hover:bg-transparent';

type MatrixContext = {
  /** Every column of the grid, the first one included. */
  columns: number;
  /** True inside the head, where a row heading must stay above the body's. */
  inHead: boolean;
};

const Context = createContext<MatrixContext>({ columns: 1, inHead: false });

type RootProps = {
  'aria-label': string;
  children: ReactNode;
  /** The frame the grid scrolls in. */
  className?: string;
  /** Every column of the grid, the first one included. */
  columns: number;
};

/**
 * A grid of rows against columns, read as a plain table so that a screen reader
 * announces the row and the column of a cell. The head and the first column
 * stay in place while the grid scrolls inside its own frame: the page never
 * scrolls sideways for it.
 */
function Root({ children, className, columns, ...props }: RootProps) {
  return (
    <Context.Provider value={{ columns, inHead: false }}>
      <Table
        aria-label={props['aria-label']}
        className="w-full border-separate border-spacing-0 text-[0.8125rem]"
        containerClassName={cn(
          'max-h-[calc(100dvh-9rem)] min-h-64 overflow-auto rounded-xl border bg-card',
          className,
        )}
      >
        {children}
      </Table>
    </Context.Provider>
  );
}

function Head({ children }: { children: ReactNode }) {
  const { columns } = useContext(Context);

  return (
    <Context.Provider value={{ columns, inHead: true }}>
      <TableHeader className="sticky top-0 z-30 [&_tr]:border-0">
        {children}
      </TableHeader>
    </Context.Provider>
  );
}

function Body({ children }: { children: ReactNode }) {
  return <TableBody>{children}</TableBody>;
}

function Row({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <TableRow className={cn(ROW, className)}>{children}</TableRow>;
}

/** The head of the first column, where the head row meets it. */
function Corner({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <TableHead
      className={cn(
        CELL,
        FIRST_COLUMN,
        'z-40 h-auto px-3 py-2.5 align-bottom font-normal text-muted-foreground',
        className,
      )}
      scope="col"
    >
      {children}
    </TableHead>
  );
}

type ColumnHeadProps = {
  children: ReactNode;
  className?: string;
  /** What a screen reader adds to a marked column, such as "opened from a link". */
  description?: string;
  /** Marks the column with a bar along its top. */
  marked?: boolean;
};

function ColumnHead({
  children,
  className,
  description,
  marked = false,
}: ColumnHeadProps) {
  return (
    <TableHead
      aria-description={marked ? description : undefined}
      className={cn(
        CELL,
        'h-auto min-w-44 px-3 py-2.5 whitespace-normal',
        marked && 'shadow-[inset_0_3px_0_var(--primary)]',
        className,
      )}
      scope="col"
    >
      {children}
    </TableHead>
  );
}

/** The heading of a row, in the first column. */
function RowHead({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const { inHead } = useContext(Context);

  return (
    <TableHead
      className={cn(
        CELL,
        FIRST_COLUMN,
        inHead ? 'z-40 py-2' : 'z-10 py-2',
        'h-auto px-3',
        className,
      )}
      scope="row"
    >
      {children}
    </TableHead>
  );
}

function Cell({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <TableCell className={cn(CELL, 'whitespace-normal', className)}>
      {children}
    </TableCell>
  );
}

type GroupToggleProps = {
  children: ReactNode;
  onToggle: () => void;
  open: boolean;
  /**
   * `row`: the heading spans the whole row. `column`: it holds the first column
   * only, and the row goes on with `GroupCell`s, such as a count per column.
   */
  span?: 'column' | 'row';
};

/** The heading of a group of rows, which folds and unfolds it. */
function GroupToggle({
  children,
  onToggle,
  open,
  span = 'row',
}: GroupToggleProps) {
  const { columns } = useContext(Context);

  return (
    <TableHead
      className={cn(
        'h-auto border-b border-border bg-app-background p-0',
        span === 'column' && cn(FIRST_COLUMN, 'z-10'),
      )}
      colSpan={span === 'row' ? columns : undefined}
      scope="rowgroup"
    >
      <Button
        aria-expanded={open}
        className="sticky left-0 h-8 justify-start gap-2 rounded-none px-3 text-xs font-semibold text-muted-foreground focus-visible:ring-inset"
        onClick={onToggle}
        type="button"
        variant="ghost"
      >
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'size-3.5 transition-transform motion-reduce:transition-none',
            !open && '-rotate-90',
          )}
        />
        {children}
      </Button>
    </TableHead>
  );
}

/** A cell of a group's heading row, beside a `GroupToggle` that spans one column. */
function GroupCell({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <TableCell
      className={cn(
        CELL,
        'bg-app-background px-3 py-2 align-middle text-xs text-muted-foreground',
        className,
      )}
    >
      {children}
    </TableCell>
  );
}

/** What the body says when there is no row to show. */
function Empty({ children }: { children: ReactNode }) {
  const { columns } = useContext(Context);

  return (
    <TableRow className={ROW}>
      <TableCell
        className="p-6 text-center whitespace-normal text-muted-foreground"
        colSpan={columns}
      >
        {children}
      </TableCell>
    </TableRow>
  );
}

export const MatrixGrid = Object.assign(Root, {
  Body,
  Cell,
  ColumnHead,
  Corner,
  Empty,
  GroupCell,
  GroupToggle,
  Head,
  Row,
  RowHead,
});
