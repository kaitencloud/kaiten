import { useRef } from 'react';

/**
 * Where the focus goes inside a card of links when the control that had it is gone: a link that
 * was unlinked takes its row, with the button that asked, away. The card's "link" button is the
 * next thing a person does, when it is offered; the switch of the ended links is always there.
 */
export function useLinksCardFocus() {
  const linkButton = useRef<HTMLButtonElement>(null);
  const endedSwitch = useRef<HTMLElement>(null);

  return {
    endedSwitch,
    focusAfterUnlink: (): HTMLElement | null =>
      linkButton.current?.isConnected
        ? linkButton.current
        : endedSwitch.current,
    linkButton,
  };
}
