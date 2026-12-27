import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vite-plus/test';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogTitle,
} from './alert-dialog';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './dialog';

function TestDialog({ variant }: { variant?: 'default' | 'form' }) {
  return (
    <Dialog open>
      <DialogContent showCloseButton={false} variant={variant}>
        <DialogHeader>
          <DialogTitle>Dialog title</DialogTitle>
        </DialogHeader>
        <DialogBody>Dialog body</DialogBody>
        <DialogFooter>Dialog footer</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Refusal({
  form = false,
  refused = false,
}: {
  form?: boolean;
  refused?: boolean;
}) {
  return (
    <main>
      <button type="button">Add grant</button>
      {form ? (
        <Dialog open>
          <DialogContent>
            <DialogTitle>New grant</DialogTitle>
          </DialogContent>
        </Dialog>
      ) : null}
      <AlertDialog open={refused}>
        <AlertDialogContent>
          <AlertDialogTitle>Refused</AlertDialogTitle>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}

describe('DialogContent', () => {
  it('keeps the default dialog chrome', () => {
    render(<TestDialog />);

    const content = screen.getByRole('dialog');
    const header = content.querySelector('[data-slot="dialog-header"]');

    expect(content).toHaveAttribute('data-variant', 'default');
    expect(content).toHaveClass('gap-4', 'p-6');
    expect(content).not.toHaveClass('gap-0', 'p-0');
    expect(header).not.toHaveClass('border-b', 'bg-muted/50', 'px-6');
  });

  it('leaves the focus to a dialog that opened as it was left', async () => {
    const { rerender } = render(<Refusal />);
    await userEvent.click(screen.getByRole('button', { name: 'Add grant' }));
    rerender(<Refusal form />);
    await waitFor(() =>
      expect(screen.getByRole('dialog')).toContainElement(
        document.activeElement as HTMLElement,
      ),
    );
    rerender(<Refusal form refused />);
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    await waitFor(() => expect(cancel).toHaveFocus());

    rerender(<Refusal refused />);
    // The focus would be taken back in a task queued as the dialog goes.
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(cancel).toHaveFocus();
  });

  it('provides the form header, scrollable body and footer zones', () => {
    render(<TestDialog variant="form" />);

    const content = screen.getByRole('dialog');
    const header = content.querySelector('[data-slot="dialog-header"]');
    const body = content.querySelector('[data-slot="dialog-body"]');
    const footer = content.querySelector('[data-slot="dialog-footer"]');

    expect(content).toHaveAttribute('data-variant', 'form');
    expect(content).toHaveClass(
      'flex',
      'max-h-[90vh]',
      'flex-col',
      'gap-0',
      'overflow-hidden',
      'p-0',
    );
    expect(header?.className).toContain(
      'group-data-[variant=form]/dialog-content:border-b',
    );
    expect(body).toHaveClass('min-h-0', 'flex-1', 'overflow-y-auto');
    expect(body?.className).toContain(
      'group-data-[variant=form]/dialog-content:px-6',
    );
    expect(footer?.className).toContain(
      'group-data-[variant=form]/dialog-content:border-t',
    );
  });
});
