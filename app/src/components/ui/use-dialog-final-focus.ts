import { useRef, type RefObject } from 'react';
import { captureOpener, keepFocusAfterClose, type Opener } from '@/lib/dialog-opener';

type FinalFocus =
  | boolean
  | { current: HTMLElement | null }
  | ((closeType: '' | 'mouse' | 'touch' | 'pen' | 'keyboard') => boolean | HTMLElement | null | void);

/**
 * The `finalFocus` of a dialog or a drawer: what the caller asked for, or its own return of the
 * focus, kept from being lost (see `keepFocusAfterClose` in `lib/dialog-opener`).
 * `rememberOpener` is called when it opens, before the focus moves into it: what holds the focus
 * then, or the control the person used last, is what opened it.
 * `content` is its popup. Base UI obeys a function even when the focus has already left the
 * popup, so the focus is not given back when something else took it: a dialog that opened
 * meanwhile keeps the focus.
 */
export function useDialogFinalFocus(
  finalFocus?: FinalFocus,
  content?: RefObject<HTMLElement | null>,
) {
  const opener = useRef<Opener | null>(null);

  return {
    finalFocus:
      finalFocus ??
      (() => {
        keepFocusAfterClose(opener.current);
        const active = document.activeElement;

        return (
          !active ||
          active === document.body ||
          content?.current?.contains(active) === true
        );
      }),
    rememberOpener: () => {
      opener.current = captureOpener();
    },
  };
}
