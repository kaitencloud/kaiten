import { describe, expect, it } from 'vite-plus/test';
import en from '@/lib/i18n/locales/en';
import { healthWith, syncedStripe } from '@/test-fixtures/billing-health-fixtures';
import { billingQuietChecks, buildBillingAttention } from '../attention';
import { t } from './summary-fixtures';

const EVERYTHING = healthWith({
  closeBacklog: { count: 1, oldestDueAt: null },
  handoff: { oldestPendingIssuedAt: null, pending: 2, reclaimedLast24h: 0 },
  heldInvoices: { byReason: { LEDGER_SEQUENCE_GAP: 3 }, count: 3 },
  overdueInvoices: 4,
  pastDueSubscriptions: 5,
  providerSync: [
    syncedStripe({ consecutiveFailures: 3, lastSyncStatus: 'FAILED' }),
  ],
  pushFailures: { count: 6, oldestFailedAt: null },
  reconciliationMismatches30d: 7,
});

describe('the billing attention', () => {
  it('draws one line for each thing the health counts, the most serious first', () => {
    const lines = buildBillingAttention(EVERYTHING, t, 'en');

    expect(lines.map(({ count, id, tone }) => [id, tone, count])).toEqual([
      ['billing-sync-STRIPE', 'destructive', 1],
      ['billing-pushFailures', 'destructive', 6],
      ['billing-overdue', 'destructive', 4],
      ['billing-pastDue', 'destructive', 5],
      ['billing-held', 'warning', 3],
      ['billing-mismatches', 'warning', 7],
      ['billing-closeBacklog', 'warning', 1],
      ['billing-handoff', 'info', 2],
    ]);
  });

  it('gives every line a place to go', () => {
    const to = Object.fromEntries(
      buildBillingAttention(EVERYTHING, t, 'en').map(({ action, id }) => [
        id,
        [action?.to, action?.search],
      ]),
    );

    expect(to).toEqual({
      'billing-closeBacklog': ['/settings/billing', undefined],
      'billing-handoff': ['/invoices', { view: 'waiting' }],
      'billing-held': ['/invoices', { view: 'held' }],
      'billing-mismatches': ['/settings/billing', undefined],
      'billing-overdue': ['/invoices', { view: 'overdue' }],
      'billing-pastDue': ['/customers/instances', { signal: 'pastDue' }],
      'billing-pushFailures': ['/invoices', { status: 'PUSH_FAILED' }],
      'billing-sync-STRIPE': ['/settings/billing', undefined],
    });
  });

  it('warns of a sync that left invoices behind, and says nothing of one that went well', () => {
    const [partial] = buildBillingAttention(
      healthWith({ providerSync: [syncedStripe({ lastSyncStatus: 'PARTIAL' })] }),
      t,
      'en',
    );

    expect(partial).toMatchObject({ id: 'billing-sync-STRIPE', tone: 'warning' });
    expect(
      buildBillingAttention(
        healthWith({ providerSync: [syncedStripe()] }),
        t,
        'en',
      ),
    ).toEqual([]);
  });

  it('names what was counted at zero, and only that', () => {
    expect(billingQuietChecks(EVERYTHING, t)).toEqual([]);
    expect(
      billingQuietChecks(healthWith({ overdueInvoices: 1 }), t),
    ).toHaveLength(6);
  });

  // The keys are put together at run time, which check:i18n-keys does not read.
  it('has words for each count', () => {
    const { checks, lines } = en.Pages.Dashboard.attention;
    const ids = buildBillingAttention(
      { ...EVERYTHING, providerSync: [] },
      t,
      'en',
    ).map((line) => line.id.replace('billing-', ''));

    expect(Object.keys(lines.billing.details).sort()).toEqual([...ids].sort());
    ids.forEach((id) => {
      expect(checks).toHaveProperty(id);
      expect(lines.billing).toHaveProperty(`${id}_one`);
      expect(lines.billing).toHaveProperty(`${id}_other`);
    });
  });
});
