import { describe, expect, it } from 'vite-plus/test';
import { formatDate } from '@/lib/format-date';
import { buildIntegrationAttention } from '../attention-integration';
import { meter, none, summaryWith, t } from './summary-fixtures';

const ids = (lines: Array<{ id: string }>) => lines.map((line) => line.id);

describe('the integration attention', () => {
  it('says nothing when every check is quiet', () => {
    expect(buildIntegrationAttention(summaryWith(), t, 'en')).toEqual([]);
  });

  it('draws one line for the refused reports, with the instances that sent them', () => {
    const summary = summaryWith({
      rejectedReports24h: {
        count: 9,
        items: [
          { instanceSlug: 'acme-prod', rejected24h: 5 },
          { instanceSlug: 'globex-prod', rejected24h: 4 },
        ],
      },
    });

    const lines = buildIntegrationAttention(summary, t, 'en');

    expect(lines).toEqual([
      {
        id: 'rejected',
        tone: 'destructive',
        count: 9,
        title: 'Pages.Dashboard.attention.lines.rejectedReports.title {"count":9}',
        detail: 'acme-prod (5) and globex-prod (4)',
        action: {
          label: 'Pages.Dashboard.attention.lines.rejectedReports.action',
          to: '/audit-trail',
        },
      },
    ]);
  });

  it('lists the meters at a limit in one line, not three and a rest', () => {
    const items = [1, 2, 3, 4, 5].map((n) =>
      meter({ customerName: `C${n}`, used: n }),
    );
    const summary = summaryWith({ limitsReached: { count: 5, items } });

    const lines = buildIntegrationAttention(summary, t, 'en');

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ id: 'limits', tone: 'destructive', count: 5 });
    expect(lines[0].detail).toBe(
      'C1 · Seats 1/20, C2 · Seats 2/20, C3 · Seats 3/20, C4 · Seats 4/20, and C5 · Seats 5/20',
    );
  });

  it('writes the names of the line in the locale it is given', () => {
    const summary = summaryWith({
      silentInstances: {
        count: 2,
        items: [{ instanceSlug: 'a' }, { instanceSlug: 'b' }],
      },
    });

    const [line] = buildIntegrationAttention(summary, t, 'fr');

    expect(line.detail).toBe('a et b');
  });

  it('says silent over the period when both records cover it', () => {
    const summary = summaryWith({
      silentInstances: { count: 1, items: [{ instanceSlug: 'a' }] },
    });

    const [line] = buildIntegrationAttention(summary, t, 'en');

    expect(line).toMatchObject({ id: 'silent', tone: 'warning', count: 1 });
    expect(line.title).toBe(
      'Pages.Dashboard.attention.lines.silents.title {"count":1,"window":"Pages.Dashboard.window.period"}',
    );
  });

  it('says silent over the days both records cover when a retention cuts them', () => {
    const summary = summaryWith(
      { silentInstances: { count: 1, items: [{ instanceSlug: 'a' }] } },
      { days: 30, usageHistoryDays: 30, auditTrailDays: 7 },
    );

    const [line] = buildIntegrationAttention(summary, t, 'en');

    expect(line.title).toContain(
      '"window":"Pages.Dashboard.window.lastDays {\\"count\\":7}"',
    );
  });

  it('draws one line for each zone behind, counting the releases it is behind', () => {
    const summary = summaryWith({
      zonesBehind: {
        count: 2,
        items: [
          {
            slug: 'eu',
            name: 'Europe',
            releasesBehind: 2,
            releaseVersion: '1.4.0',
            instances: 12,
          },
          {
            slug: 'us',
            name: 'US',
            releasesBehind: 1,
            releaseVersion: null,
            instances: 0,
          },
        ],
      },
    });

    const lines = buildIntegrationAttention(summary, t, 'en');

    expect(lines.map(({ id, tone, count }) => ({ id, tone, count }))).toEqual([
      { id: 'zone-eu', tone: 'warning', count: 2 },
      { id: 'zone-us', tone: 'warning', count: 1 },
    ]);
    expect(lines[0].title).toBe(
      'Pages.Dashboard.attention.lines.zoneBehind.title {"zone":"Europe","count":2}',
    );
    expect(lines[0].detail).toBe(
      'Pages.Dashboard.attention.lines.zoneBehind.detail {"release":"1.4.0","instances":12}',
    );
    expect(lines[1].detail).toContain('"release":"—"');
    expect(lines[0].action?.to).toBe('/releases');
  });

  it('draws one muted line for each token about to expire', () => {
    const expiresAt = '2026-12-15T12:00:00.000Z';
    const summary = summaryWith({
      tokensExpiring30d: {
        count: 1,
        items: [
          {
            slug: 'ci',
            name: 'CI token',
            expiresAt,
            serviceAccountName: 'Pipelines',
          },
        ],
      },
    });

    const [line] = buildIntegrationAttention(summary, t, 'en');

    expect(line).toEqual({
      id: 'token-ci',
      tone: 'muted',
      count: 1,
      title: `Pages.Dashboard.attention.lines.tokenExpiring.title ${JSON.stringify({
        name: 'CI token',
        when: formatDate(expiresAt),
      })}`,
      detail:
        'Pages.Dashboard.attention.lines.tokenExpiring.detail {"account":"Pipelines"}',
      action: {
        label: 'Pages.Dashboard.attention.lines.tokenExpiring.action',
        to: '/integrations/service-accounts',
      },
    });
  });

  it('reads the checks in the order of the card, the instances not healthy last', () => {
    const summary = summaryWith({
      rejectedReports24h: {
        count: 1,
        items: [{ instanceSlug: 'a', rejected24h: 1 }],
      },
      limitsReached: { count: 1, items: [meter()] },
      silentInstances: { count: 1, items: [{ instanceSlug: 'a' }] },
      zonesBehind: {
        count: 1,
        items: [
          {
            slug: 'eu',
            name: 'Europe',
            releasesBehind: 1,
            releaseVersion: '1',
            instances: 1,
          },
        ],
      },
      tokensExpiring30d: {
        count: 1,
        items: [
          {
            slug: 'ci',
            name: 'CI',
            expiresAt: '2026-12-15T12:00:00.000Z',
            serviceAccountName: 'P',
          },
        ],
      },
      nearThreshold: { count: 1, items: [meter({ limitReached: false })] },
      instancesNotHealthy: {
        count: 1,
        items: [
          {
            customerName: 'Acme',
            instanceName: 'Acme prod',
            instanceSlug: 'acme-prod',
            status: 'DEGRADED',
          },
        ],
      },
    });

    const lines = buildIntegrationAttention(summary, t, 'en');

    expect(ids(lines)).toEqual([
      'rejected',
      'limits',
      'silent',
      'zone-eu',
      'token-ci',
      'near',
      'status-acme-prod',
    ]);
    expect(lines.at(-1)?.tone).toBe('warning');
  });

  it('leaves out a check whose count is zero even when it carries items', () => {
    const summary = summaryWith({
      limitsReached: { count: 0, items: [meter()] },
      nearThreshold: none,
    });

    expect(buildIntegrationAttention(summary, t, 'en')).toEqual([]);
  });

  it('draws a line for the flags that are on and were not evaluated', () => {
    const summary = {
      ...summaryWith(),
      featureFlags: {
        perFlag: [
          { enabled: true, evaluations: 0, name: 'idle', slug: 'idle' },
          { enabled: false, evaluations: 0, name: 'off', slug: 'off' },
        ],
      },
    } as unknown as Parameters<typeof buildIntegrationAttention>[0];

    expect(buildIntegrationAttention(summary, t, 'en')).toMatchObject([
      { count: 1, detail: 'idle', id: 'never-evaluated' },
    ]);
  });
});
