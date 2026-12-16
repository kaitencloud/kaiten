import { describe, expect, it } from 'vite-plus/test';
import type { DashboardInstanceReports, InvoiceSummary } from '@/api-client';
import type { InstancesBilling } from '@/domains/billing';
import { byLongestWait, waitingSince } from '../invoices-to-handle';
import { trialsEnding } from '../trials-ending';

const invoice = (id: string, overrides: Partial<InvoiceSummary>) =>
  ({
    collectionMethod: 'SEND_INVOICE',
    createdAt: '2026-09-01T00:00:00Z',
    dueAt: null,
    id,
    issuedAt: null,
    overdue: false,
    ...overrides,
  }) as InvoiceSummary;

const ISSUED = '2026-09-10T00:00:00Z';
const DUE = '2026-12-30T00:00:00Z';

describe('since when an invoice waits', () => {
  it.each([
    ['late', { dueAt: DUE, issuedAt: ISSUED, overdue: true }, 'due', DUE],
    // Stuck now, whatever the date it is due.
    ['a push that fails', { dueAt: DUE, issuedAt: ISSUED }, 'issued', ISSUED],
    [
      'a refused card',
      {
        collectionMethod: 'CHARGE_AUTOMATICALLY',
        dueAt: DUE,
        issuedAt: ISSUED,
        overdue: true,
      },
      'issued',
      ISSUED,
    ],
    ['held', {}, 'composed', '2026-09-01T00:00:00Z'],
  ] satisfies [string, Partial<InvoiceSummary>, string, string][])(
    'reads %s',
    (_label, overrides, kind, at) => {
      expect(waitingSince(invoice('one', overrides))).toEqual({ at, kind });
    },
  );

  it('puts the longest wait first', () => {
    const failing = invoice('failing', { dueAt: DUE, issuedAt: ISSUED });
    const held = invoice('held', { createdAt: '2026-12-10T00:00:00Z' });

    expect([held, failing].sort(byLongestWait)).toEqual([failing, held]);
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
