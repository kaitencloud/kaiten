import type {
  DashboardInstanceReports,
  DashboardMeter,
  DashboardSummary,
} from '@/api-client';
import type { DashboardSummaryRange } from '../queries/dashboard-summary';
import type { Standing } from './standing';

/**
 * What the summary says of one instance's activity: its standing, the meter
 * behind it, and when it last reported usage and last read an entitlement.
 *
 * `lastReportAt` and `lastReadAt` are null when the last event is older than
 * the window the answer was computed over (`StandingWindow`), not when there
 * never was one: an organization keeps its usage history and its audit trail
 * for a limited time. Say "nothing since <window start>", never "never".
 */
export type InstanceReading = {
  instanceSlug: string;
  instanceName: string;
  customerSlug: string;
  customerName: string;
  standing: Standing;
  /** The meter that decides the standing, when one does: the worst one. */
  headline: DashboardMeter | null;
  /** The last accepted usage report since `usageHistoryFrom`. */
  lastReportAt: string | null;
  /** The last entitlement value read since `auditTrailFrom`. */
  lastReadAt: string | null;
  /** Neither of them, nor a refused report, since the start of its window. */
  silent: boolean;
  /** Usage reports accepted over the period. */
  accepted: number;
  /** Usage reports refused over the period. */
  rejected: number;
  /** Usage reports refused over the last 24 hours. */
  rejected24h: number;
};

/**
 * The window a summary was computed over. The accepted usage reports are read
 * from the usage history and the reads and refused reports from the audit
 * trail, each from its own start: the period's first day, or later when the
 * organization keeps that record for less. `usageHistoryDays` and
 * `auditTrailDays` are the calendar days each one covers, today included.
 */
export type StandingWindow = {
  range: DashboardSummaryRange;
  /** The days of the period. */
  days: number;
  from: string;
  to: string;
  usageHistoryFrom: string;
  usageHistoryDays: number;
  auditTrailFrom: string;
  auditTrailDays: number;
  /**
   * The start of the days both records cover: the later of the two starts. An
   * instance with no report and no read has none since then, whichever record
   * is meant.
   */
  coveredFrom: string;
  /** The days from `coveredFrom`, the fewer of the two records' days. */
  coveredDays: number;
};

/** The standing of every instance of the organization, over one window. */
export type InstanceReadings = {
  window: StandingWindow;
  /** Every instance, in the order of the summary. */
  readings: InstanceReading[];
  /** The reading of an instance, or null for one the summary does not list (created since). */
  readingOf: (instanceSlug: string) => InstanceReading | null;
};

function toReading(reports: DashboardInstanceReports): InstanceReading {
  return {
    instanceSlug: reports.instanceSlug,
    instanceName: reports.instanceName,
    customerSlug: reports.customerSlug,
    customerName: reports.customerName,
    standing: reports.standing,
    headline: reports.headline ?? null,
    lastReportAt: reports.lastReportAt ?? null,
    lastReadAt: reports.lastReadAt ?? null,
    silent: reports.silent,
    accepted: reports.accepted,
    rejected: reports.rejected,
    rejected24h: reports.rejected24h,
  };
}

function toWindow(range: DashboardSummary['range']): StandingWindow {
  const usageHistoryIsLater =
    Date.parse(range.usageHistoryFrom) >= Date.parse(range.auditTrailFrom);

  return {
    range: range.range,
    days: range.days,
    from: range.from,
    to: range.to,
    usageHistoryFrom: range.usageHistoryFrom,
    usageHistoryDays: range.usageHistoryDays,
    auditTrailFrom: range.auditTrailFrom,
    auditTrailDays: range.auditTrailDays,
    coveredFrom: usageHistoryIsLater
      ? range.usageHistoryFrom
      : range.auditTrailFrom,
    coveredDays: Math.min(range.usageHistoryDays, range.auditTrailDays),
  };
}

/**
 * The per-instance reading of a summary: `usageReports.byInstance`, keyed by
 * instance slug, with the window it was computed over. The API ranks every meter
 * of an instance, so the standing and the headline come as they are: nothing is
 * recomputed here.
 */
export function readInstanceStandings(
  summary: DashboardSummary,
): InstanceReadings {
  const readings = summary.usageReports.byInstance.map(toReading);
  const bySlug = new Map(
    readings.map((reading) => [reading.instanceSlug, reading]),
  );

  return {
    window: toWindow(summary.range),
    readings,
    readingOf: (instanceSlug) => bySlug.get(instanceSlug) ?? null,
  };
}

/**
 * When the instance last did something the summary sees: the later of its last
 * report and its last read. Null when it did neither since the start of the
 * window it covers (`StandingWindow.coveredFrom`), which is not "never".
 */
export function lastActivityAt(reading: InstanceReading): string | null {
  const latest = [reading.lastReportAt, reading.lastReadAt]
    .filter((value): value is string => Boolean(value))
    .sort((a, b) => Date.parse(a) - Date.parse(b))
    .at(-1);

  return latest ?? null;
}
