import { describe, expect, it } from 'vite-plus/test';
import type { DashboardInstanceReports, InvoiceSummary } from '@/api-client';
import type { InstancesBilling } from '@/domains/billing';
import { invoicesToHandle } from '../invoices-to-handle';
import { trialsEnding } from '../trials-ending';

const invoice = (id: string, dueAt: string | null, createdAt: string) =>
  ({ createdAt, dueAt, id }) as InvoiceSummary;

describe('the invoices to handle', () => {
  it('lists each once, the one that has waited longest first', () => {
    const late = invoice('late', '2026-10-01T00:00:00Z', '2026-09-01T00:00:00Z');
    const held = invoice('held', null, '2026-09-20T00:00:00Z');
    const later = invoice('later', '2026-11-01T00:00:00Z', '2026-08-01T00:00:00Z');

    expect(
      invoicesToHandle([later, late, held, late]).map(({ id }) => id),
    ).toEqual(['held', 'late', 'later']);
  });
});

describe('the trials ending', () => {
  const now = new Date('2026-10-07T12:00:00Z');
  const instances = ['a', 'b', 'c', 'd'].map(
    (instanceSlug) => ({ instanceSlug }) as DashboardInstanceReports,
  );
  const subscription = (status: string, trialEndsAt?: string, stops = false) =>
    ({
      cancelAtPeriodEnd: stops,
      currentPeriodEnd: '2026-11-01T00:00:00Z',
      rawStatus: status,
      status,
      trialEndsAt,
    }) as ReturnType<InstancesBilling['summaryOf']>;

  it('keeps the trials, the soonest first and one with no known end last', () => {
    const rows = trialsEnding(
      instances,
      (slug) =>
        ({
          a: subscription('TRIAL'),
          b: subscription('TRIAL', '2026-10-20T00:00:00Z'),
          c: subscription('ACTIVE'),
          d: subscription('TRIAL', '2026-10-09T00:00:00Z', true),
        })[slug] ?? null,
      now,
    );

    expect(
      rows.map(({ instance, stops }) => [instance.instanceSlug, stops]),
    ).toEqual([
      ['d', true],
      ['b', false],
      ['a', false],
    ]);
  });
});
