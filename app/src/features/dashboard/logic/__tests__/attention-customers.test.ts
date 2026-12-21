import { describe, expect, it } from 'vite-plus/test';
import type { DashboardMeter } from '@/api-client';
import {
  buildCustomersAttention,
  customersQuietChecks,
} from '../attention-customers';
import { healthWith as health } from '@/test-fixtures/billing-health-fixtures';
import { meter, none, summaryWith, t } from './summary-fixtures';

/** Five instances at a limit, as the API lists them: the worst first. */
function fiveLimits(): DashboardMeter[] {
  return [1, 2, 3, 4, 5].map((n) =>
    meter({
      customerName: `Customer ${n}`,
      instanceName: `Instance ${n}`,
      instanceSlug: `instance-${n}`,
      entitlementSlug: 'seats',
    }),
  );
}

const ids = (lines: Array<{ id: string }>) => lines.map((line) => line.id);

describe('the customers attention, with limits reached', () => {
  it('spells out the first three and counts the rest in one more line', () => {
    const items = fiveLimits();
    const summary = summaryWith({ limitsReached: { count: 5, items } });

    const lines = buildCustomersAttention(summary, t, 'en');

    expect(ids(lines)).toEqual([
      'limit-instance-1-seats',
      'limit-instance-2-seats',
      'limit-instance-3-seats',
      'limit-more',
    ]);
    expect(lines.slice(0, 3).map((line) => line.count)).toEqual([1, 1, 1]);
    expect(lines[3]).toEqual({
      id: 'limit-more',
      tone: 'destructive',
      count: 2,
      title: 'Pages.Dashboard.attention.more {"count":2}',
      action: {
        label: 'Pages.Dashboard.fleet.viewAll',
        to: '/customers/instances',
      },
    });
  });

  it('adds no more line at exactly three', () => {
    const summary = summaryWith({
      limitsReached: { count: 3, items: fiveLimits().slice(0, 3) },
    });

    const lines = buildCustomersAttention(summary, t, 'en');

    expect(ids(lines)).toEqual([
      'limit-instance-1-seats',
      'limit-instance-2-seats',
      'limit-instance-3-seats',
    ]);
  });

  it('counts what is left from the count of the check, not from its items', () => {
    // The API may carry fewer items than there are findings.
    const summary = summaryWith({
      limitsReached: { count: 40, items: fiveLimits() },
    });

    const lines = buildCustomersAttention(summary, t, 'en');

    expect(lines.at(-1)).toMatchObject({ id: 'limit-more', count: 37 });
  });

  it('leads each line to the entitlements of its instance', () => {
    const summary = summaryWith({
      limitsReached: { count: 1, items: fiveLimits().slice(0, 1) },
    });

    const [line] = buildCustomersAttention(summary, t, 'en');

    expect(line).toMatchObject({
      tone: 'destructive',
      action: {
        label: 'Pages.Dashboard.attention.lines.limitReached.action',
        to: '/customers/instances/instance-1/entitlements',
      },
    });
  });

  it('words a hard limit and a soft one with their own detail', () => {
    const summary = summaryWith({
      limitsReached: {
        count: 2,
        items: [
          meter({ hardLimit: true, used: 20, maxAllowed: 20 }),
          meter({
            hardLimit: false,
            allowancePercent: 10,
            used: 22,
            maxAllowed: 22,
            granted: 20,
          }),
        ],
      },
    });

    const [hard, soft] = buildCustomersAttention(summary, t, 'en');

    expect(hard.detail).toBe(
      'Pages.Dashboard.attention.lines.limitReached.detailHard {"used":"20","max":"20","instance":"Acme prod"}',
    );
    expect(soft.detail).toBe(
      'Pages.Dashboard.attention.lines.limitReached.detailSoft {"used":"22","max":"22","allowance":10,"instance":"Acme prod"}',
    );
  });
});

describe('the customers attention, with the health of billing', () => {
  const summary = summaryWith({});

  it('draws no billing line when the health is absent', () => {
    expect(buildCustomersAttention(summary, t, 'en')).toEqual([]);
    expect(buildCustomersAttention(summary, t, 'en', undefined)).toEqual([]);
    expect(buildCustomersAttention(summary, t, 'en', null)).toEqual([]);
  });

  it('draws none either when the health finds nothing', () => {
    expect(buildCustomersAttention(summary, t, 'en', health())).toEqual([]);
  });

  it('keeps what a customer owes, and leaves the rest to the Billing view', () => {
    const lines = buildCustomersAttention(
      summary,
      t,
      'en',
      health({
        pastDueSubscriptions: 2,
        overdueInvoices: 3,
        heldInvoices: { byReason: {}, count: 4 },
        pushFailures: { count: 1, oldestFailedAt: null },
      }),
    );

    expect(lines.map(({ id, tone, count }) => ({ id, tone, count }))).toEqual([
      { id: 'billing-pastDue', tone: 'destructive', count: 2 },
      { id: 'billing-overdue', tone: 'destructive', count: 3 },
    ]);
    expect(lines[0].title).toBe(
      'Pages.Dashboard.attention.lines.billing.pastDue {"count":2}',
    );
    expect(lines.map((line) => line.action)).toMatchObject([
      { search: { signal: 'pastDue' }, to: '/customers/instances' },
      { search: { view: 'overdue' }, to: '/invoices' },
    ]);
  });
});

describe('the customers attention, with cards about to expire', () => {
  it('says how many, after what is already late', () => {
    const lines = buildCustomersAttention(
      summaryWith({}),
      t,
      'en',
      health({ overdueInvoices: 1, paymentMethodsExpiring30d: 2 }),
    );

    expect(lines.map(({ count, id, tone }) => [id, tone, count])).toEqual([
      ['billing-overdue', 'destructive', 1],
      ['cardsExpiring', 'warning', 2],
    ]);
  });
});

describe('what the customers view checked and found quiet', () => {
  const PAYMENTS = 'Pages.Dashboard.attention.checks.latePayments';
  const CARDS = 'Pages.Dashboard.attention.checks.cardsExpiring';

  it.each([
    ['nothing wrong', health(), [PAYMENTS, CARDS]],
    // One check that found something does not hide that the other ran.
    ['a card expiring', health({ paymentMethodsExpiring30d: 1 }), [PAYMENTS]],
    ['a late invoice', health({ overdueInvoices: 1 }), [CARDS]],
    ['no read of billing', undefined, []],
  ])('with %s', (_label, read, labels) => {
    expect(customersQuietChecks(summaryWith({}), t, read)).toEqual(labels);
  });
});

describe('the customers attention, in order', () => {
  it('reads the checks in the order of the card', () => {
    const summary = summaryWith({
      limitsReached: { count: 1, items: [meter()] },
      archivedVersions: {
        count: 1,
        items: [
          {
            customerName: 'Acme',
            instanceName: 'Acme prod',
            instanceSlug: 'acme-prod',
            licenseName: 'Pro',
            version: 1,
            defaultLicenseName: null,
          },
        ],
      },
      nearThreshold: { count: 1, items: [meter({ limitReached: false })] },
      silentInstances: {
        count: 1,
        items: [
          {
            customerName: 'Acme',
            instanceName: 'Acme test',
            instanceSlug: 'acme-test',
          },
        ],
      },
      instancesNotHealthy: {
        count: 1,
        items: [
          {
            customerName: 'Acme',
            instanceName: 'Acme prod',
            instanceSlug: 'acme-prod',
            status: 'INCIDENT',
          },
        ],
      },
    });

    const lines = buildCustomersAttention(
      summary,
      t,
      'en',
      health({ overdueInvoices: 3 }),
    );

    expect(ids(lines)).toEqual([
      'limit-acme-prod-seats',
      'billing-overdue',
      'archived-acme-prod',
      'near-acme-prod-seats',
      'silent-acme-test',
      'status-acme-prod',
    ]);
    expect(lines.find((line) => line.id === 'status-acme-prod')?.tone).toBe(
      'destructive',
    );
  });

  it('says nothing when every check is quiet', () => {
    expect(
      buildCustomersAttention(
        summaryWith({ limitsReached: none, nearThreshold: none }),
        t,
        'en',
      ),
    ).toEqual([]);
  });
});
