import type { InvoiceSummary } from '@/api-client';

export type Waiting = { at: string; kind: 'due' | 'issued' | 'composed' };

/**
 * Since when an invoice waits for a hand. Its due date when it was sent and is late;
 * a card that was refused, or a push that fails, is stuck since the invoice was
 * issued, whatever its due date; a held one was never issued.
 */
export function waitingSince(
  invoice: Pick<
    InvoiceSummary,
    'collectionMethod' | 'createdAt' | 'dueAt' | 'issuedAt' | 'overdue'
  >,
): Waiting {
  if (
    invoice.overdue &&
    invoice.dueAt &&
    invoice.collectionMethod === 'SEND_INVOICE'
  ) {
    return { at: invoice.dueAt, kind: 'due' };
  }
  return invoice.issuedAt
    ? { at: invoice.issuedAt, kind: 'issued' }
    : { at: invoice.createdAt, kind: 'composed' };
}

/** The invoice that has waited longest first. */
export const byLongestWait = (a: InvoiceSummary, b: InvoiceSummary) =>
  Date.parse(waitingSince(a).at) - Date.parse(waitingSince(b).at);
