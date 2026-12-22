import { type RefObject, useEffect, useState } from 'react';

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

/**
 * Gives the picker the focus when the form is drawn after the dialog opened, once its lists are
 * read, at once or after a Retry. The control that held the focus goes away as the form arrives, a
 * Retry included, and the dialog then takes the focus back to itself on the next frame, over what
 * was just given: the picker is given it again two frames later if it was lost, to the dialog or
 * to the page. A focus a person has put somewhere meanwhile stays there.
 */
export function useLatePickerFocus(
  formRef: RefObject<HTMLFormElement | null>,
  takesFocus: boolean,
) {
  useEffect(() => {
    const picker = takesFocus ? pickerOf(formRef.current) : true;
    if (picker === true) {
      return;
    }
    picker.focus();
    const again = () => {
      const held = document.activeElement;
      if (
        held === document.body ||
        held === formRef.current?.closest('[role="dialog"]')
      ) {
        picker.focus();
      }
    };
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(again);
    });

    return () => cancelAnimationFrame(frame);
  }, [formRef, takesFocus]);
}
