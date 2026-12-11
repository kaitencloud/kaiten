import type { PropsWithChildren, ReactNode } from 'react';
import {
  FilterSearchInput,
  FilterToolbarFilterButton,
  FilterToolbarFiltersRow,
  FilterToolbarProvider,
  type UseFilterBuilderResult,
} from '@/functionals/filters';
import { cn } from '@/lib/utils';
import { ColumnChooserProvider } from '../column-chooser/column-chooser-context';
import { DataTableColumnsButton } from '../column-chooser/data-table-columns-button';

/**
 * The one gap between the blocks of a list page, set here and nowhere else: between the
 * toolbar and what is under it (`below`), between the blocks of a stack (`stack`) and
 * between a block above the toolbar and the toolbar (`above`). The distance from the page
 * header, or from the tabs, to the toolbar is not this gap: it is the layout's own top
 * padding, and is the same whatever the page.
 */
const GAP = { above: 'pt-4', below: 'mt-4', stack: 'gap-4' } as const;

type FilterTableLayoutRootProps<TData> = PropsWithChildren<{
  className?: string;
  /**
   * Turns on the Columns button beside the Filter button: the person hides
   * columns of the `DataTable` inside, and the choice is kept in this browser
   * for this table (the value names it, `instances`) and the organization.
   */
  columnChooser?: string;
  controller: UseFilterBuilderResult<TData>;
  showAdvancedOption?: boolean;
  /**
   * The toolbar comes under other blocks of the page (a period, counts: see `Controls`),
   * not under the page header: the gap above it is then the layout's gap, not the
   * distance from the header.
   */
  stacked?: boolean;
}>;

const Root = <TData,>({
  className,
  columnChooser,
  controller,
  showAdvancedOption = false,
  stacked = false,
  children,
}: FilterTableLayoutRootProps<TData>) => {
  const layout = (
    <FilterToolbarProvider
      controller={controller}
      showAdvancedOption={showAdvancedOption}
    >
      <div
        className={cn(
          'flex h-full min-h-0 flex-col',
          stacked ? GAP.above : 'pt-6',
          className,
        )}
        data-slot="filter-table-layout"
      >
        {children}
      </div>
    </FilterToolbarProvider>
  );

  return columnChooser ? (
    <ColumnChooserProvider tableId={columnChooser}>
      {layout}
    </ColumnChooserProvider>
  ) : (
    layout
  );
};

type FilterTableLayoutToolbarProps = PropsWithChildren<{
  className?: string;
}>;

const Toolbar = ({ className, children }: FilterTableLayoutToolbarProps) => (
  <div className={cn('space-y-3', className)} data-slot="filter-table-toolbar">
    {children}
  </div>
);

type FilterTableLayoutToolbarRowProps = PropsWithChildren<{
  className?: string;
}>;

const ToolbarRow = ({
  className,
  children,
}: FilterTableLayoutToolbarRowProps) => (
  <div
    className={cn('flex flex-col gap-3 md:flex-row md:items-start', className)}
  >
    {children}
  </div>
);

type FilterTableLayoutSearchProps = {
  buttonClassName?: string;
  className?: string;
  filterId: string;
  inputClassName?: string;
  children?: ReactNode;
  /**
   * A control that goes on the same line after the Filter and Columns buttons (the period
   * a page reads its standing over): it is the page's, and the layout only gives it the
   * place, so no page draws a row of its own for it.
   */
  trailing?: ReactNode;
};

const Search = ({
  buttonClassName,
  children,
  className,
  filterId,
  inputClassName,
  trailing,
}: FilterTableLayoutSearchProps) => (
  <div
    className={cn(
      // From `sm` the group is a row that wraps, and from `md` it takes the room the
      // actions leave: a control that does not fit goes to a line of its own in the
      // group, and never pushes the actions out of the line.
      'flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center md:min-w-0 md:flex-1',
      className,
    )}
  >
    <FilterSearchInput
      filterId={filterId}
      className={cn('w-full sm:w-[320px]', inputClassName)}
    />
    {children}
    <FilterToolbarFilterButton className={cn('sm:shrink-0', buttonClassName)} />
    <DataTableColumnsButton className={cn('sm:shrink-0', buttonClassName)} />
    {trailing}
  </div>
);

type FilterTableLayoutActionsProps = PropsWithChildren<{
  className?: string;
}>;

const Actions = ({ className, children }: FilterTableLayoutActionsProps) => (
  <div className={cn('flex shrink-0 items-center md:ml-auto', className)}>
    {children}
  </div>
);

type FilterTableLayoutFiltersProps = {
  className?: string;
};

const Filters = ({ className }: FilterTableLayoutFiltersProps) => (
  <FilterToolbarFiltersRow className={className} />
);

type FilterTableLayoutContentProps = PropsWithChildren<{
  className?: string;
}>;

const Content = ({ className, children }: FilterTableLayoutContentProps) => (
  <div
    className={cn(GAP.below, 'flex-1 min-h-0', className)}
    data-slot="filter-table-content"
  >
    {children}
  </div>
);

type FilterTableLayoutControlsProps = PropsWithChildren<{
  className?: string;
}>;

/**
 * The blocks that sit with the toolbar and are neither the toolbar nor the table: a period
 * control, counts. They are one stack, with the layout's gap between them and between
 * them and the block before; the table or the toolbar after them is one gap further.
 * Put them under the toolbar, or above it in a layout that is `stacked`.
 */
const Controls = ({ className, children }: FilterTableLayoutControlsProps) => (
  <div
    className={cn('flex shrink-0 flex-col', GAP.below, GAP.stack, className)}
    data-slot="filter-table-controls"
  >
    {children}
  </div>
);

export const FilterTableLayout = Object.assign(Root, {
  Toolbar,
  ToolbarRow,
  Search,
  Actions,
  Filters,
  Controls,
  Content,
});
