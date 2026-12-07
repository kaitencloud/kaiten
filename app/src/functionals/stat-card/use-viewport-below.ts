import { useCallback, useSyncExternalStore } from 'react';

/** Tailwind's breakpoints this functional reads, in px. */
export const MD_BREAKPOINT = 768;
export const LG_BREAKPOINT = 1024;

const belowQuery = (breakpoint: number) => `(max-width: ${breakpoint - 1}px)`;

/**
 * Whether the viewport is narrower than `breakpoint`. Read on the first
 * render, so a row never shows one way and then switches, and followed when
 * the window is resized.
 */
export function useViewportBelow(breakpoint: number) {
  const subscribe = useCallback(
    (onChange: () => void) => {
      // jsdom has no matchMedia: the snapshot is then simply never invalidated.
      if (typeof window.matchMedia !== 'function') {
        return () => {};
      }

      const mql = window.matchMedia(belowQuery(breakpoint));
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    },
    [breakpoint],
  );
  const getSnapshot = () =>
    typeof window.matchMedia === 'function'
      ? window.matchMedia(belowQuery(breakpoint)).matches
      : window.innerWidth < breakpoint;

  return useSyncExternalStore(subscribe, getSnapshot);
}
