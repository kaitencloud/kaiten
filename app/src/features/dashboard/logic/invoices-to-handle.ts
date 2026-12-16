import type { InvoiceSummary } from '@/api-client';

/** Since when an invoice waits: its due date once it was issued, else the day it was composed. */
export const waitingSince = (
  invoice: Pick<InvoiceSummary, 'createdAt' | 'dueAt'>,
): string => invoice.dueAt ?? invoice.createdAt;

/**
 * The invoices of several reads as one list, the one that has waited longest
 * first. A refused payment past its due date comes back from two reads and is
 * listed once.
 */
export function invoicesToHandle(
  invoices: readonly InvoiceSummary[],
): InvoiceSummary[] {
  return [
    ...new Map(invoices.map((invoice) => [invoice.id, invoice])).values(),
  ].sort((a, b) => Date.parse(waitingSince(a)) - Date.parse(waitingSince(b)));
}
