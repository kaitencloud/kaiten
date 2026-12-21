import { describe, expect, it } from 'vite-plus/test';
import type {
  DashboardInstanceReports,
  DashboardMeter,
  DashboardSummary,
} from '@/api-client';
import {
  buildFleet,
  countStandings,
  STANDING_ORDER,
} from '../logic/standing';

const meter = (overrides: Partial<DashboardMeter> = {}) =>
  ({
    entitlementSlug: 'seats',
    instanceSlug: 'acme-prod',
    limitReached: true,
    ...overrides,
  }) as DashboardMeter;

function reports(
  overrides: Partial<DashboardInstanceReports>,
): DashboardInstanceReports {
  return {
    accepted: 0,
    customerName: 'Acme',
    customerSlug: 'acme',
    instanceName: 'Prod',
    instanceSlug: 'acme-prod',
    lastReadAt: null,
    lastReportAt: null,
    licenseName: 'Pro',
    licenseState: 'PUBLISHED',
    rejected: 0,
    rejected24h: 0,
    silent: false,
    standing: 'healthy',
    ...overrides,
  } as DashboardInstanceReports;
}

function summaryOf(byInstance: DashboardInstanceReports[]): DashboardSummary {
  return { usageReports: { byInstance } } as unknown as DashboardSummary;
}

const slugs = (rows: Array<{ instanceSlug: string }>) =>
  rows.map((row) => row.instanceSlug);

describe('buildFleet', () => {
  it('puts the instances that need attention first', () => {
    const fleet = buildFleet(
      summaryOf([
        reports({ instanceSlug: 'healthy', standing: 'healthy' }),
        reports({ instanceSlug: 'silent', standing: 'silent' }),
        reports({ instanceSlug: 'at-limit', standing: 'atLimit' }),
        reports({ instanceSlug: 'watch', standing: 'watch' }),
      ]),
    );

    expect(slugs(fleet)).toEqual(['at-limit', 'watch', 'silent', 'healthy']);
    expect(fleet.map((row) => row.standing)).toEqual(STANDING_ORDER);
  });

  it('sorts by customer name within a standing', () => {
    const fleet = buildFleet(
      summaryOf([
        reports({ instanceSlug: 'c', customerName: 'Initech' }),
        reports({ instanceSlug: 'a', customerName: 'Acme' }),
        reports({ instanceSlug: 'g', customerName: 'Globex' }),
      ]),
    );

    expect(slugs(fleet)).toEqual(['a', 'g', 'c']);
  });

  it('sorts by instance name within a customer', () => {
    const fleet = buildFleet(
      summaryOf([
        reports({ instanceSlug: 'acme-test', instanceName: 'Test' }),
        reports({ instanceSlug: 'acme-prod', instanceName: 'Prod' }),
        reports({ instanceSlug: 'acme-dev', instanceName: 'Dev' }),
      ]),
    );

    expect(slugs(fleet)).toEqual(['acme-dev', 'acme-prod', 'acme-test']);
  });

  it('ranks the standing above the customer and the customer above the instance', () => {
    const fleet = buildFleet(
      summaryOf([
        reports({
          instanceSlug: 'globex-a',
          customerName: 'Globex',
          instanceName: 'A',
          standing: 'healthy',
        }),
        reports({
          instanceSlug: 'acme-z',
          customerName: 'Acme',
          instanceName: 'Z',
          standing: 'healthy',
        }),
        reports({
          instanceSlug: 'acme-b',
          customerName: 'Acme',
          instanceName: 'B',
          standing: 'healthy',
        }),
        reports({
          instanceSlug: 'zeta-a',
          customerName: 'Zeta',
          instanceName: 'A',
          standing: 'atLimit',
        }),
      ]),
    );

    expect(slugs(fleet)).toEqual(['zeta-a', 'acme-b', 'acme-z', 'globex-a']);
  });

  it('carries the headline meter of a row, or null when none decides', () => {
    const headline = meter({ instanceSlug: 'a' });
    const fleet = buildFleet(
      summaryOf([
        reports({ instanceSlug: 'a', standing: 'atLimit', headline }),
        reports({ instanceSlug: 'b', customerName: 'Beta' }),
      ]),
    );

    expect(fleet[0].headline).toBe(headline);
    expect(fleet[1].headline).toBeNull();
  });

  it('keeps the reports of the instance on its row', () => {
    const source = reports({ instanceSlug: 'a', customerSlug: 'acme' });

    const [row] = buildFleet(summaryOf([source]));

    expect(row).toMatchObject({
      instanceSlug: 'a',
      instanceName: 'Prod',
      customerSlug: 'acme',
      customerName: 'Acme',
      standing: 'healthy',
    });
    expect(row.reports).toBe(source);
  });

  it('leaves the order of the summary as it was', () => {
    const byInstance = [
      reports({ instanceSlug: 'healthy', standing: 'healthy' }),
      reports({ instanceSlug: 'at-limit', standing: 'atLimit' }),
    ];

    buildFleet(summaryOf(byInstance));

    expect(slugs(byInstance)).toEqual(['healthy', 'at-limit']);
  });

  it('has no row for an organization with no instance', () => {
    expect(buildFleet(summaryOf([]))).toEqual([]);
  });
});

describe('countStandings', () => {
  it('reads the counts of the API, not the rows of the page', () => {
    const summary = {
      usageReports: { byInstance: [reports({ standing: 'healthy' })] },
      figures: {
        instances: {
          byStanding: { atLimit: 4, watch: 3, silent: 2, healthy: 1, other: 9 },
        },
      },
    } as unknown as DashboardSummary;

    expect(countStandings(summary)).toEqual({
      atLimit: 4,
      watch: 3,
      silent: 2,
      healthy: 1,
    });
  });
});
