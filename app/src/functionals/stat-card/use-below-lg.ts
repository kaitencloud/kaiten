import { useSyncExternalStore } from 'react';

// Tailwind's `lg`: below it, a row that asks for it turns dense.
const LG_BREAKPOINT = 1024;
const BELOW_LG_QUERY = `(max-width: ${LG_BREAKPOINT - 1}px)`;

function subscribe(onChange: () => void) {
  // jsdom has no matchMedia: the snapshot is then simply never invalidated.
  if (typeof window.matchMedia !== 'function') {
    return () => {};
  }

  const mql = window.matchMedia(BELOW_LG_QUERY);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
}

function getSnapshot() {
  return typeof window.matchMedia === 'function'
    ? window.matchMedia(BELOW_LG_QUERY).matches
    : window.innerWidth < LG_BREAKPOINT;
}

/**
 * Whether the viewport is narrower than `lg`. Read on the first render, so a
 * row never shows at one density and then switches.
 */
export function useBelowLg() {
  return useSyncExternalStore(subscribe, getSnapshot);
}
