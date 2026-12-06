import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';

type LicenseMatrixCellPopoverProps = {
  /** The editor, given what closes it once applied or cancelled. */
  editor: (close: () => void) => ReactNode;
  /** The trigger's accessible name, when its content is not one (an icon). */
  label?: string;
  trigger: ReactNode;
  triggerClassName: string;
  /** A configuration's JSON needs the room. */
  wide?: boolean;
};

/**
 * A cell's editor, opened beside it. The focus stays in the editor until it
 * is applied, cancelled or closed with Escape, as in a dialog; the page around
 * it is not locked. It is never taller than the room the screen leaves it, and
 * scrolls inside when its editor is taller.
 */
export function LicenseMatrixCellPopover({
  editor,
  label,
  trigger,
  triggerClassName,
  wide,
}: LicenseMatrixCellPopoverProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  function close() {
    setOpen(false);
  }

  return (
    <Popover modal="trap-focus" onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        aria-label={label}
        className={triggerClassName}
        title={label}
        type="button"
      >
        {trigger}
      </PopoverTrigger>
      {/* No taller than the room beside the cell, and scrolling inside: on a
          phone with its keyboard open, the soft-limit and configuration
          editors stay usable to their Apply. */}
      <PopoverContent
        align="start"
        className={cn(
          wide ? 'w-96' : 'w-80',
          'max-h-(--available-height) max-w-[calc(100vw-2rem)] overflow-y-auto',
        )}
        collisionPadding={8}
      >
        {open ? editor(close) : null}
        {/* What lets a touch screen reader leave the editor, whose focus it
            holds: Base UI traps the focus only with a close part inside. */}
        <PopoverClose className="sr-only">{t('Common.close')}</PopoverClose>
      </PopoverContent>
    </Popover>
  );
}
