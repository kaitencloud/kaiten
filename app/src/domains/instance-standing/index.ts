// The standing of an instance -- at a limit, to watch, silent or healthy -- as
// the dashboard summary computes it over every meter of the organization, for
// the screens that show it next to something else: the dashboard's fleet, the
// lists of instances and customers. Business rules and a read of the API rather
// than infrastructure, shared by several features -- hence a domain. Keep
// imports to this module going through this barrel (module public API), never
// via subpaths.
export { StandingBadge } from './components/standing-badge';
export {
  type DashboardSummaryAccess,
  type InstanceStandings,
  useCachedStandingWindow,
  useDashboardSummaryAccess,
  useInstanceStandings,
} from './hooks';
export {
  type InstanceReading,
  type InstanceReadings,
  lastActivityAt,
  readInstanceStandings,
  type StandingWindow,
} from './logic/readings';
export {
  buildFleet,
  countStandings,
  type FleetRow,
  type Standing,
  STANDING_ORDER,
} from './logic/standing';
export {
  DASHBOARD_SUMMARY_RANGES,
  DEFAULT_DASHBOARD_SUMMARY_RANGE,
  type DashboardSummaryRange,
  dashboardSummaryQueryOptions,
} from './queries';
