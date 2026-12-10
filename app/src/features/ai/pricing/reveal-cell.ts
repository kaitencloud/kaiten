import { revealMatrixCell } from '@/functionals/matrix-grid';
import { type CellRef, formatCell } from './rate-card-model';

function findCell(cell: CellRef) {
  return document.querySelector<HTMLElement>(
    `[data-cell="${CSS.escape(formatCell(cell))}"]`,
  );
}

/**
 * Brings the cell of the open panel into view inside the grid's own scroller.
 * The panel takes room from the grid when it opens; on a narrow screen it is
 * laid over the right of the grid instead, and what it covers does not count
 * as in view.
 */
export function revealCell(cell: CellRef, panel?: HTMLElement | null) {
  revealMatrixCell(findCell(cell), panel);
}

export function focusCell(cell: CellRef) {
  requestAnimationFrame(() => findCell(cell)?.focus());
}
