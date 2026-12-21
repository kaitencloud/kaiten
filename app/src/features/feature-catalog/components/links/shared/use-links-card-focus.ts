import { useCallback, useRef } from 'react';

/**
 * Where the focus goes inside a card of links when the control that had it is gone: a link that
 * was unlinked takes its row, with the button that asked, away. The link to the dialog that links
 * is the next thing a person does, when it is offered; the switch of the ended links is always
 * there.
 */
export function useLinksCardFocus() {
  const linkElement = useRef<HTMLElement | null>(null);
  const endedSwitch = useRef<HTMLElement>(null);
  const linkRef = useCallback((element: HTMLElement | null) => {
    linkElement.current = element;
  }, []);

  return {
    endedSwitch,
    focusInCard: (): HTMLElement | null =>
      linkElement.current?.isConnected
        ? linkElement.current
        : endedSwitch.current,
    linkRef,
  };
}
