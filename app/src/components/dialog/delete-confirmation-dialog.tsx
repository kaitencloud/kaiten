import { Trash2Icon } from 'lucide-react';
import type { ReactElement, ReactNode, RefObject } from 'react';
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

export interface DeleteConfirmationDialogProps {
  /** The button that opens it. Leave it out to open it with `open`, from a
   * menu item for instance, which closes with its menu. */
  trigger?: ReactElement;
  open?: boolean;
  title: string;
  description: ReactNode;
  cancelLabel: string;
  confirmLabel: string;
  onConfirm: () => void;
  /** Keeps the destructive action out of reach, e.g. while a precondition is
   * still being checked or has failed; the description says why. */
  confirmDisabled?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Where the focus goes when it closes; without a trigger, the element that
   * opened it (a menu's button) has to be named. */
  finalFocus?: RefObject<HTMLElement | null>;
}

export function DeleteConfirmationDialog({
  trigger,
  title,
  description,
  cancelLabel,
  confirmLabel,
  onConfirm,
  confirmDisabled,
  open,
  onOpenChange,
  finalFocus,
}: DeleteConfirmationDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      {trigger ? <AlertDialogTrigger render={trigger} /> : null}
      <AlertDialogContent size="sm" finalFocus={finalFocus}>
        <AlertDialogHeader className="w-full min-w-0">
          <AlertDialogMedia className="bg-destructive-subtle text-destructive-subtle-foreground">
            <Trash2Icon />
          </AlertDialogMedia>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription className="w-full min-w-0 max-w-full whitespace-normal wrap-anywhere text-center">
            {description}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel variant="outline">{cancelLabel}</AlertDialogCancel>
          <AlertDialogClose
            render={
              <AlertDialogAction
                variant="destructive"
                onClick={onConfirm}
                disabled={confirmDisabled}
              >
                {confirmLabel}
              </AlertDialogAction>
            }
          />
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
