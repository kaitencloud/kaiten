// What the console says of a flag beyond what the flag is: what it serves at an
// instant, the signals that ask for a look and the rank they give it, and the dated
// rollouts of a set of flags. Pure readings of the configuration, with the
// evaluations and the vouchers the caller brings: no CEL is evaluated. Keep imports
// to this module going through this barrel (module public API), never via subpaths.
export { FlagSignalBadges } from './components/flag-signal-badges';
export {
  type FlagEvaluation,
  readFlagEvaluations,
} from './logic/flag-evaluations';
export {
  type DatedRollout,
  flagLadder,
  type FlagServing,
  type RolloutState,
  variantsServedBy,
} from './logic/flag-serving';
export {
  activeVariantGrants,
  compareAttention,
  countSignal,
  type FlagReading,
  grantingVouchers,
  readFlag,
  SIGNAL_FILTERS,
  SIGNAL_PREDICATES,
  type SignalFilter,
  type SignalKind,
} from './logic/flag-signals';
export {
  type CalendarRow,
  DAY_MS,
  type FixedSplit,
  matchesRolloutState,
  ROLLOUT_STATES,
  rolloutCalendar,
  type RolloutCalendarData,
  type UpcomingEvent,
  upcomingRollouts,
  utcDaysBetween,
} from './logic/rollout-calendar';
export {
  disabledSourceText,
  formatCalendarDate,
  formatRolloutPercentage,
  rolloutDetails,
  sourceName,
  standingText,
} from './logic/rollout-text';
