import { Button } from '@/components/ui/button';
import type { CellData, RowData } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, SortAsc } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { rememberHeaderTitle } from '../../logic/column-chooser';
import type { Column, ColumnDef } from '../../types/data-table.types';

export type DataTableSortHeaderProps<
  TData extends RowData,
  TValue extends CellData = CellData,
> = {
  column: Column<TData, TValue>;
  children: ReactNode;
  className?: string;
  description?: string;
};

export function DataTableSortHeader<
  TData extends RowData,
  TValue extends CellData = CellData,
>({
  column,
  children,
  className,
  description,
}: DataTableSortHeaderProps<TData, TValue>) {
  const { t } = useTranslation();
  const descriptionId = useId();

  if (!column.getCanSort()) {
    return <div className={cn(className)}>{children}</div>;
  }

  const sorted = column.getIsSorted();
  const columnLabel =
    typeof children === 'string' ? children : String(column.id);
  const ariaLabel =
    sorted === 'desc'
      ? t('Common.tableSortAriaDesc', { column: columnLabel })
      : sorted === 'asc'
        ? t('Common.tableSortAriaAsc', { column: columnLabel })
        : t('Common.tableSortAriaNone', { column: columnLabel });

  const button = (
    <Button
      aria-describedby={description ? descriptionId : undefined}
      type="button"
      variant="ghost"
      size="sm"
      className={cn(
        'group -ms-3 h-8 rounded-lg px-2.5',
        // Ghost without an accent color: transparent background on the bg-muted header, neutral hover via --card (styles.css)
        'bg-transparent text-muted-foreground hover:bg-card hover:text-foreground',
        'dark:hover:bg-card',
        'focus-visible:ring-border/50 focus-visible:ring-offset-2 focus-visible:ring-offset-muted',
      )}
      aria-label={ariaLabel}
      onClick={column.getToggleSortingHandler()}
    >
      <span>{children}</span>
      {sorted === 'desc' ? (
        <ArrowDown className="ms-2 size-4 shrink-0" aria-hidden />
      ) : sorted === 'asc' ? (
        <ArrowUp className="ms-2 size-4 shrink-0" aria-hidden />
      ) : (
        <SortAsc
          className="ms-2 size-4 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
          aria-hidden
        />
      )}
    </Button>
  );
  return (
    <div className={cn('flex items-center gap-2', className)}>
      {description ? (
        <Tooltip>
          <TooltipTrigger render={button} />
          <TooltipContent className="max-w-xs">{description}</TooltipContent>
        </Tooltip>
      ) : (
        button
      )}
      {description ? (
        <span className="sr-only" id={descriptionId}>
          {description}
        </span>
      ) : null}
    </div>
  );
}

export function dataTableSortableHeader<
  TData extends RowData,
  TValue extends CellData = CellData,
>(title: ReactNode, description?: string): ColumnDef<TData, TValue>['header'] {
  const header: ColumnDef<TData, TValue>['header'] = ({ column }) => (
    <DataTableSortHeader column={column} description={description}>
      {title}
    </DataTableSortHeader>
  );
  // The column chooser lists the column under the same title.
  rememberHeaderTitle(header, title);
  return header;
}
