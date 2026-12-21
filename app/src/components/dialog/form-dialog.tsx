import { type ComponentProps, type ReactNode, Suspense } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { DialogFormSkeleton } from './dialog-form-skeleton';

export interface FormDialogProps {
  open: boolean;
  /**
   * Called when the dialog asks to open or close. The details name the reason: `escape-key`,
   * `outside-press` and `close-press` are what a person does, and Base UI has `trigger-press`,
   * `focus-out`, `imperative-action` and `none` too. A dialog that refuses some closes names
   * the reasons it refuses and takes the rest.
   */
  onOpenChange: NonNullable<ComponentProps<typeof Dialog>['onOpenChange']>;
  children: ReactNode;
  /** Width/layout overrides for the dialog panel (defaults to `sm:max-w-lg`). */
  className?: string;
  disablePointerDismissal?: boolean;
  /**
   * What takes the focus when the dialog opens: the first field of a form by default. A dialog
   * whose first decision is not its first field names the control that is.
   */
  initialFocus?: ComponentProps<typeof DialogContent>['initialFocus'];
  /**
   * What takes the focus when the dialog closes: the control that opened it by default. A dialog
   * whose opener may be gone by then names the control that stays.
   */
  finalFocus?: ComponentProps<typeof DialogContent>['finalFocus'];
}

/**
 * FormDialog - composition-based dialog shell for forms
 *
 * Fixed header and footer, scrollable content, max height of 90vh.
 *
 * Usage:
 * ```tsx
 * <FormDialog open={open} onOpenChange={setOpen} className="sm:max-w-5xl">
 *   <FormDialog.Header>
 *     <FormDialog.Title>My Form</FormDialog.Title>
 *     <FormDialog.Description>Fill out the form</FormDialog.Description>
 *   </FormDialog.Header>
 *   <FormDialog.Content>
 *     <YourFormContent />
 *   </FormDialog.Content>
 *   <FormDialog.Footer>
 *     <Button>Submit</Button>
 *   </FormDialog.Footer>
 * </FormDialog>
 * ```
 */
function Root({
  open,
  onOpenChange,
  children,
  className,
  disablePointerDismissal,
  initialFocus,
  finalFocus,
}: FormDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      disablePointerDismissal={disablePointerDismissal}
    >
      <DialogContent
        className={cn('flex max-h-[90vh] flex-col sm:max-w-lg', className)}
        finalFocus={finalFocus}
        initialFocus={initialFocus}
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}

function Header({ className, ...props }: ComponentProps<typeof DialogHeader>) {
  return <DialogHeader className={cn('shrink-0', className)} {...props} />;
}

function Content({
  className,
  children,
  loadingFields = 3,
}: {
  className?: string;
  children: ReactNode;
  /** Field-placeholder count for the loading skeleton (defaults to 3). */
  loadingFields?: number;
}) {
  return (
    <div
      className={cn(
        'no-scrollbar -mx-6 flex-1 overflow-y-auto px-6',
        className,
      )}
    >
      <Suspense
        fallback={
          <DialogFormSkeleton fields={loadingFields} className="space-y-4" />
        }
      >
        <div className="space-y-4">{children}</div>
      </Suspense>
    </div>
  );
}

function Footer({ className, ...props }: ComponentProps<typeof DialogFooter>) {
  return <DialogFooter className={cn('shrink-0', className)} {...props} />;
}

export const FormDialog = Object.assign(Root, {
  Header,
  Title: DialogTitle,
  Description: DialogDescription,
  Content,
  Footer,
});
