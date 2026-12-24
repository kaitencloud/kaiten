import { useEffect, useRef } from 'react';

/**
 * Keeps the focus in a region whose content changes under it. A control that holds the focus and
 * is then taken out of the page ("Load more" once the last page is read, "Retry" once the read
 * starts again) leaves the focus on the body, and the next Tab starts from the top of the page.
 * The region takes the focus instead, so that the next Tab goes on from where the person was. It
 * acts only for a focus that was in the region and was lost: a person who moved the focus
 * elsewhere keeps it there. The region is given the returned `ref`, `onBlur` and `onFocus`, a
 * `tabIndex` of -1 and a name.
 */
export function useKeepFocus<Region extends HTMLElement>() {
  const ref = useRef<Region>(null);
  const inside = useRef(false);

  // After every render: what held the focus is gone, and the focus fell to the body.
  useEffect(() => {
    const active = document.activeElement;
    if (inside.current && (active === null || active === document.body)) {
      ref.current?.focus({ preventScroll: true });
    }
  });

  return {
    onBlur: () => {
      inside.current = false;
    },
    onFocus: () => {
      inside.current = true;
    },
    ref,
  };
}
