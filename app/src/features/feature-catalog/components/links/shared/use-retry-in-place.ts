import { useEffect, useRef, useState } from 'react';

type UseRetryInPlaceOptions = {
  /** The read failed. */
  failed: boolean;
  /** The control of the card that takes the focus once the button that read again is gone. */
  focusAfterRetry: () => HTMLElement | null;
  onRetry: () => void;
  /** The read is on its way. */
  reading: boolean;
};

/**
 * The "Retry" of a read of a card that failed. Asking again keeps what says the read failed, and
 * its button greyed out, until the read answers, so that a keyboard stays on the button
 * meanwhile. A read that fails again leaves the focus there. When the button goes away, because
 * the read succeeded or was refused to a session that is offered no button, the focus it held
 * goes to the control the card names. The ask is forgotten once the read has answered, so that a
 * later read nobody asked for does not look like a failure.
 *
 * `answered` counts the asks that have been answered. What says the read failed takes it as its
 * key, so that a retry that fails again puts it in the page anew, as a first failure does.
 */
export function useRetryInPlace({
  failed,
  focusAfterRetry,
  onRetry,
  reading,
}: UseRetryInPlaceOptions) {
  // `asked` until the read is seen on its way, `out` until it answers.
  const [ask, setAsk] = useState<'asked' | 'none' | 'out'>('none');
  const [answered, setAnswered] = useState(0);
  const retrying = ask !== 'none' && reading;
  if (ask === 'asked' && reading) {
    setAsk('out');
  } else if (!reading && (ask === 'out' || (ask === 'asked' && !failed))) {
    // A read can answer before it was seen on its way: nothing read and nothing failed says so.
    setAsk('none');
    setAnswered(answered + 1);
  }
  const showsFailure = failed || retrying;
  const button = useRef<HTMLButtonElement>(null);
  const held = useRef(false);

  // After every render: the button that held the focus is gone, and the focus fell to the body.
  useEffect(() => {
    if (button.current !== null || !held.current) {
      return;
    }
    held.current = false;
    const active = document.activeElement;
    if (active === null || active === document.body) {
      focusAfterRetry()?.focus();
    }
  });

  return {
    answered,
    /** What the button takes beside its look. */
    buttonProps: {
      className: 'aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
      disabled: retrying,
      focusableWhenDisabled: true,
      onBlur: () => {
        // A change of tab or of window blurs the button and leaves it the active element.
        if (document.activeElement !== button.current) {
          held.current = false;
        }
      },
      onClick: () => {
        setAsk('asked');
        onRetry();
      },
      onFocus: () => {
        held.current = true;
      },
      ref: button,
      type: 'button' as const,
    },
    retrying,
    showsFailure,
  };
}
