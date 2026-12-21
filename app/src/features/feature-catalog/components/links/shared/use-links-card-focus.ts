import { useRef } from 'react';

/**
 * Where the focus goes inside a card of links when the control that had it is gone: a link that
 * was unlinked takes its row, with the button that asked, away, and a link made to the last
 * flag or entitlement there was to link takes the "link" button away. The "link" button is the
 * next thing a person does, when it is offered; the switch of the ended links is always there.
 */
export function useLinksCardFocus() {
  const linkButton = useRef<HTMLButtonElement>(null);
  const endedSwitch = useRef<HTMLElement>(null);

  return {
    endedSwitch,
    focusInCard: (): HTMLElement | null =>
      linkButton.current?.isConnected
        ? linkButton.current
        : endedSwitch.current,
    linkButton,
  };
}
