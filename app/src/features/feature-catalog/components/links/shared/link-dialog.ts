import { useState } from 'react';

/**
 * What the dialog that links holds while its request is out: nothing closes it, so that the
 * answer is read where it was asked for. `setHeld` is for the body, which knows when the request
 * is out; `handleOpenChange` is for the dialog.
 */
export function useHeldLinkDialog(onOpenChange: (open: boolean) => void) {
  const [held, setHeld] = useState(false);

  return {
    handleOpenChange: (next: boolean) => {
      if (!next && held) {
        return;
      }
      onOpenChange(next);
    },
    held,
    setHeld,
  };
}

const FIRST_CONTROL =
  'button:not([disabled]), [role="combobox"]:not([disabled]), input:not([type="hidden"]):not([disabled]), textarea:not([disabled])';

/**
 * What takes the focus when a link dialog opens: the first control of its form, which is the
 * picker, the one field that is required. The dialog's own choice is the first field in the order
 * of the markup it knows, which may be an optional one that comes after it.
 */
export const pickerOf = (form: HTMLElement | null): HTMLElement | true =>
  form?.querySelector<HTMLElement>(FIRST_CONTROL) ?? true;
