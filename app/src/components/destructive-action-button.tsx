import { Button } from '@/components/ui/button';
import { Trash } from 'lucide-react';
import type { ReactNode } from 'react';
import { DeleteConfirmationDialog } from '@/components/dialog';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

type DestructiveActionButtonProps = {
  label: ReactNode;
  title: string;
  description: ReactNode;
  cancelLabel: string;
  confirmLabel: string;
  onConfirm: () => void;
  disabled?: boolean;
  /**
   * Its action is running: it cannot be pressed, and it keeps the focus, which a disabled button
   * drops onto the page.
   */
  busy?: boolean;
  /** Why the action is blocked, shown on hover and focus while disabled. */
  disabledReason?: string;
  className?: string;
};

export function DestructiveActionButton({
  label,
  title,
  description,
  cancelLabel,
  confirmLabel,
  onConfirm,
  disabled = false,
  busy = false,
  disabledReason,
  className,
}: DestructiveActionButtonProps) {
  const button = (
    <Button
      variant="destructive"
      size="sm"
      className={cn(
        'aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
        className ?? 'gap-2',
      )}
      disabled={disabled || busy}
      focusableWhenDisabled={busy}
    >
      <Trash className="size-4" />
      {label}
    </Button>
  );

  // A disabled button swallows pointer events, so a focusable wrapper carries
  // the tooltip that says why the action is blocked, as the tables' delete
  // action does. There is no confirmation to open in that state.
  if (disabled && disabledReason) {
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger
            render={
              <span tabIndex={0} className="inline-flex">
                {button}
              </span>
            }
          />
          <TooltipContent className="max-w-64 whitespace-pre-line">
            {disabledReason}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  return (
    <DeleteConfirmationDialog
      trigger={button}
      title={title}
      description={description}
      cancelLabel={cancelLabel}
      confirmLabel={confirmLabel}
      onConfirm={onConfirm}
    />
  );
}
