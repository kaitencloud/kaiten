import { describe, expect, it } from 'vite-plus/test';
import type {
  DashboardInstanceReports,
  DashboardMeter,
  DashboardSummary,
} from '@/api-client';
import { lastActivityAt, readInstanceStandings } from '../logic/readings';

const RANGE: DashboardSummary['range'] = {
  auditTrailDays: 30,
  auditTrailFrom: '2026-11-12T00:00:00Z',
  days: 30,
  from: '2026-11-12T00:00:00Z',
  range: '30d',
  to: '2026-12-11T00:00:00Z',
  usageHistoryDays: 30,
  usageHistoryFrom: '2026-11-12T00:00:00Z',
};

function reports(
  overrides: Partial<DashboardInstanceReports> = {},
): DashboardInstanceReports {
  return {
    accepted: 12,
    customerName: 'Acme',
    customerSlug: 'acme',
    instanceName: 'Prod',
    instanceSlug: 'acme-prod',
    lastReadAt: null,
    lastReportAt: null,
    licenseName: 'Pro',
    licenseState: 'PUBLISHED',
    rejected: 3,
    rejected24h: 1,
    silent: false,
    standing: 'healthy',
    ...overrides,
  };
}

function summaryOf(
  byInstance: DashboardInstanceReports[],
  range: Partial<DashboardSummary['range']> = {},
): DashboardSummary {
  return {
    range: { ...RANGE, ...range },
    usageReports: { byInstance },
  } as unknown as DashboardSummary;
}

describe('readInstanceStandings', () => {
  it('keys the reading of each instance by its slug', () => {
    const { readingOf, readings } = readInstanceStandings(
      summaryOf([
        reports({ instanceSlug: 'acme-prod', standing: 'atLimit' }),
        reports({ instanceSlug: 'acme-test', standing: 'silent' }),
      ]),
    );

    expect(readings.map((reading) => reading.instanceSlug)).toEqual([
      'acme-prod',
      'acme-test',
    ]);
    expect(readingOf('acme-prod')?.standing).toBe('atLimit');
    expect(readingOf('acme-test')?.standing).toBe('silent');
  });

  it('has no reading for an instance the summary does not list', () => {
    const { readingOf } = readInstanceStandings(summaryOf([reports()]));

    expect(readingOf('created-since')).toBeNull();
  });

  it('carries the standing, the headline meter, the last events and the silence of the row', () => {
    const headline = { entitlementSlug: 'seats' } as DashboardMeter;

    const { readingOf } = readInstanceStandings(
      summaryOf([
        reports({
          headline,
          lastReadAt: '2026-12-10T08:00:00Z',
          lastReportAt: '2026-12-09T08:00:00Z',
          standing: 'watch',
        }),
      ]),
    );

    expect(readingOf('acme-prod')).toEqual({
      accepted: 12,
      customerName: 'Acme',
      customerSlug: 'acme',
      headline,
      instanceName: 'Prod',
      instanceSlug: 'acme-prod',
      lastReadAt: '2026-12-10T08:00:00Z',
      lastReportAt: '2026-12-09T08:00:00Z',
      rejected: 3,
      rejected24h: 1,
      silent: false,
      standing: 'watch',
    });
  });

  it('reads a headline the API leaves out as none', () => {
    const { readingOf } = readInstanceStandings(summaryOf([reports()]));

    expect(readingOf('acme-prod')?.headline).toBeNull();
  });

  it('keeps a last event the window does not reach as null, with the window that says since when', () => {
    const { readingOf, window } = readInstanceStandings(
      summaryOf([reports({ silent: true, standing: 'silent' })], {
        auditTrailDays: 14,
        auditTrailFrom: '2026-11-28T00:00:00Z',
        usageHistoryDays: 30,
        usageHistoryFrom: '2026-11-12T00:00:00Z',
      }),
    );

    const reading = readingOf('acme-prod');
    expect(reading?.lastReportAt).toBeNull();
    expect(reading?.lastReadAt).toBeNull();
    expect(window).toMatchObject({
      auditTrailDays: 14,
      auditTrailFrom: '2026-11-28T00:00:00Z',
      usageHistoryDays: 30,
      usageHistoryFrom: '2026-11-12T00:00:00Z',
    });
  });

  describe('the window', () => {
    it('is the period and the start and the days each record covers', () => {
      const { window } = readInstanceStandings(summaryOf([]));

      expect(window).toEqual({
        auditTrailDays: 30,
        auditTrailFrom: '2026-11-12T00:00:00Z',
        coveredDays: 30,
        coveredFrom: '2026-11-12T00:00:00Z',
        days: 30,
        from: '2026-11-12T00:00:00Z',
        range: '30d',
        to: '2026-12-11T00:00:00Z',
        usageHistoryDays: 30,
        usageHistoryFrom: '2026-11-12T00:00:00Z',
      });
    });

    it.each([
      {
        name: 'the audit trail',
        auditTrailDays: 14,
        auditTrailFrom: '2026-11-28T00:00:00Z',
        usageHistoryDays: 30,
        usageHistoryFrom: '2026-11-12T00:00:00Z',
        coveredFrom: '2026-11-28T00:00:00Z',
        coveredDays: 14,
      },
      {
        name: 'the usage history',
        auditTrailDays: 30,
        auditTrailFrom: '2026-11-12T00:00:00Z',
        usageHistoryDays: 11,
        usageHistoryFrom: '2026-12-01T00:00:00Z',
        coveredFrom: '2026-12-01T00:00:00Z',
        coveredDays: 11,
      },
    ])(
      'covers, from where the shorter record starts, the days it keeps: $name',
      ({ coveredDays, coveredFrom, ...range }) => {
        const { window } = readInstanceStandings(summaryOf([], range));

        expect(window).toMatchObject({ coveredDays, coveredFrom });
      },
    );

    it('compares the starts as instants, not as text', () => {
      const { window } = readInstanceStandings(
        summaryOf([], {
          auditTrailFrom: '2026-11-12T00:00:00+02:00',
          usageHistoryFrom: '2026-11-11T23:00:00Z',
        }),
      );

      // 22:00Z on the 11th against 23:00Z on the 11th.
      expect(window.coveredFrom).toBe('2026-11-11T23:00:00Z');
    });
  });
});

describe('lastActivityAt', () => {
  const reading = (overrides: {
    lastReadAt: string | null;
    lastReportAt: string | null;
  }) => {
    const { readingOf } = readInstanceStandings(
      summaryOf([reports(overrides)]),
    );
    return readingOf('acme-prod')!;
  };

  it('is the later of the last report and the last read', () => {
    expect(
      lastActivityAt(
        reading({
          lastReadAt: '2026-12-10T08:00:00Z',
          lastReportAt: '2026-12-09T08:00:00Z',
        }),
      ),
    ).toBe('2026-12-10T08:00:00Z');
    expect(
      lastActivityAt(
        reading({
          lastReadAt: '2026-12-01T08:00:00Z',
          lastReportAt: '2026-12-09T08:00:00Z',
        }),
      ),
    ).toBe('2026-12-09T08:00:00Z');
  });

  it('is the one that exists when the other is out of the window', () => {
    expect(
      lastActivityAt(
        reading({ lastReadAt: null, lastReportAt: '2026-12-09T08:00:00Z' }),
      ),
    ).toBe('2026-12-09T08:00:00Z');
  });

  it('is null when both are, which says nothing since the window starts, not never', () => {
    expect(lastActivityAt(reading({ lastReadAt: null, lastReportAt: null }))).toBe(
      null,
    );
  });
});
