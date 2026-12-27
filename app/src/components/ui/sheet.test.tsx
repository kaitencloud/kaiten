import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps, useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { trackLastUsedControl } from '@/lib/dialog-opener';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogTitle,
} from './alert-dialog';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from './sheet';

/** What becomes of the button once it has opened the sheet. */
type Opener = 'kept' | 'redrawn' | 'gone' | 'disabled';

function Page({
  opener = 'kept',
  finalFocus,
}: {
  opener?: Opener;
  finalFocus?: ComponentProps<typeof SheetContent>['finalFocus'];
}) {
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(false);

  return (
    <main>
      <h1>Customers</h1>
      {opener === 'gone' && used ? null : (
        <button
          disabled={opener === 'disabled' && used}
          // Another element each time the sheet opens or closes, as a page drawn again has.
          key={opener === 'redrawn' ? String(open) : 'button'}
          onClick={() => {
            setOpen(true);
            setUsed(true);
          }}
          type="button"
        >
          Manage
        </button>
      )}
      <Sheet onOpenChange={setOpen} open={open}>
        <SheetContent finalFocus={finalFocus}>
          <SheetTitle>Drawer</SheetTitle>
          <input aria-label="Name" />
        </SheetContent>
      </Sheet>
    </main>
  );
}

function SecondField() {
  const second = useRef<HTMLInputElement>(null);

  return (
    <Sheet open>
      <SheetContent initialFocus={second}>
        <SheetTitle>Drawer</SheetTitle>
        <input aria-label="First" />
        <input aria-label="Second" ref={second} />
      </SheetContent>
    </Sheet>
  );
}

function Refusal({
  drawer = false,
  refused = false,
  ownRef = false,
}: {
  drawer?: boolean;
  refused?: boolean;
  ownRef?: boolean;
}) {
  const popup = useRef<HTMLDivElement>(null);

  return (
    <main>
      <h1>Prices</h1>
      <button type="button">Add price</button>
      {drawer ? (
        <Sheet open>
          <SheetContent {...(ownRef ? { ref: popup } : {})}>
            <SheetTitle>New price</SheetTitle>
          </SheetContent>
        </Sheet>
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

/** Lets the frames pass in which the focus is moved, and watched after a close. */
const frames = (ms = 200) => act(() => vi.advanceTimersByTimeAsync(ms));

const manage = () => screen.getByRole('button', { name: 'Manage' });
const title = () => screen.getByRole('heading', { level: 1 });

async function openAndClose(opener = manage()) {
  await userEvent.click(opener);
  await frames();
  const sheet = screen.getByRole('dialog');
  expect(sheet).toContainElement(document.activeElement as HTMLElement);

  fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });
  await frames();
  expect(sheet).not.toBeInTheDocument();
}

describe('the focus of a sheet', () => {
  let stop: () => void;

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'],
    });
    // jsdom lays nothing out: without a box, the opener reads as not shown.
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([
      {},
    ] as unknown as DOMRectList);
    stop = trackLastUsedControl();
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns to the button that opened it when the page drew another in its place', async () => {
    render(<Page opener="redrawn" />);
    const first = manage();

    await openAndClose();

    expect(manage()).not.toBe(first);
    expect(manage()).toHaveFocus();
  });

  it('goes to the title of the page when what opened it is gone', async () => {
    render(<Page opener="gone" />);

    await openAndClose();

    expect(title()).toHaveFocus();
  });

  it('goes to the title of the page when what opened it is disabled', async () => {
    render(<Page opener="disabled" />);

    await openAndClose();

    expect(title()).toHaveFocus();
  });

  it('returns to the very button that opened it, not to another of the same name', async () => {
    render(
      <>
        <button type="button">Manage</button>
        <Page />
      </>,
    );
    const button = screen.getAllByRole('button', { name: 'Manage' })[1]!;

    await openAndClose(button);

    expect(button).toHaveFocus();
  });

  it('is left to a caller that asks for no return', async () => {
    render(<Page finalFocus={false} />);

    await openAndClose();

    expect(document.body).toHaveFocus();
  });

  it('keeps the first focus a caller names', async () => {
    render(<SecondField />);
    await frames();

    expect(screen.getByRole('textbox', { name: 'Second' })).toHaveFocus();
  });

  it('is on the sheet itself when a finger opened it, so that no keyboard comes up', async () => {
    render(
      <Sheet>
        <SheetTrigger>Open</SheetTrigger>
        <SheetContent>
          <SheetTitle>Drawer</SheetTitle>
          <input aria-label="Name" />
        </SheetContent>
      </Sheet>,
    );
    await userEvent.pointer({ keys: '[TouchA]', target: screen.getByRole('button', { name: 'Open' }) });
    await frames();

    expect(screen.getByRole('dialog')).toHaveFocus();
  });

  it('leaves the focus to a dialog that opened as the sheet was left', async () => {
    const { rerender } = render(<Refusal />);
    await userEvent.click(screen.getByRole('button', { name: 'Add price' }));
    rerender(<Refusal drawer />);
    await frames();
    expect(screen.getByRole('dialog')).toContainElement(
      document.activeElement as HTMLElement,
    );
    rerender(<Refusal drawer refused />);
    await frames();
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(cancel).toHaveFocus();

    rerender(<Refusal refused />);
    await frames();

    expect(cancel).toHaveFocus();
  });

  it('leaves the focus to a dialog that opened, for a caller with a ref of its own', async () => {
    const { rerender } = render(<Refusal ownRef />);
    await userEvent.click(screen.getByRole('button', { name: 'Add price' }));
    rerender(<Refusal drawer ownRef />);
    await frames();
    rerender(<Refusal drawer ownRef refused />);
    await frames();
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(cancel).toHaveFocus();

    rerender(<Refusal ownRef refused />);
    await frames();

    expect(cancel).toHaveFocus();
  });
});
