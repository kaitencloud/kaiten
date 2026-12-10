type Box = { left: number; right: number; top: number; bottom: number };

/**
 * How far a scroller has to move for a cell to be fully in view, given what
 * stays put over its content: the first column on the left, the head on top.
 * Zero on an axis where the cell is already clear of them. A cell wider or
 * taller than the room left is aligned on its start.
 */
export function revealOffset(
  cell: Box,
  scroller: Box,
  pinned: { left: number; top: number },
): { x: number; y: number } {
  const axis = (start: number, end: number, from: number, to: number) => {
    if (start < from || end - start > to - from) {
      return start - from;
    }

    return end > to ? end - to : 0;
  };

  return {
    x: axis(cell.left, cell.right, scroller.left + pinned.left, scroller.right),
    y: axis(cell.top, cell.bottom, scroller.top + pinned.top, scroller.bottom),
  };
}

/** The part of the scroller a panel laid over it leaves in sight. */
function visibleBox(scroller: HTMLElement, panel?: HTMLElement | null): Box {
  const box = scroller.getBoundingClientRect();
  if (!panel || getComputedStyle(panel).position !== 'fixed') {
    return box;
  }
  const over = panel.getBoundingClientRect();
  const covers = over.left < box.right && over.right > box.left;

  return {
    bottom: box.bottom,
    left: box.left,
    right: covers ? Math.min(box.right, over.left) : box.right,
    top: box.top,
  };
}

/**
 * Brings the cell that holds `element` into view inside the grid's own
 * scroller, clear of the pinned first column and head. A panel that takes room
 * from the grid would otherwise leave a cell of a far column out of sight: the
 * page itself never scrolls sideways for it. A panel laid over the grid (a
 * fixed one, on a narrow screen) is passed as `panel`: what it covers does not
 * count as in view.
 */
export function revealMatrixCell(
  element: HTMLElement | null,
  panel?: HTMLElement | null,
) {
  const scroller = element?.closest<HTMLElement>(
    '[data-slot="table-container"]',
  );
  const corner = scroller?.querySelector<HTMLElement>('thead th');
  const head = scroller?.querySelector<HTMLElement>('thead');
  const target = element?.closest<HTMLElement>('td, th');
  if (!scroller || !corner || !head || !target) {
    return;
  }
  // A cell of a row pinned in the head: only its column can be off view.
  const inHead = head.contains(target);
  const offset = revealOffset(
    target.getBoundingClientRect(),
    visibleBox(scroller, panel),
    {
      left: corner.getBoundingClientRect().width,
      top: inHead ? 0 : head.getBoundingClientRect().height,
    },
  );
  scroller.scrollLeft += offset.x;
  if (!inHead) {
    scroller.scrollTop += offset.y;
  }
}
