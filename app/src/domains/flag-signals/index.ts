// What the console says of a flag beyond what the flag is: what it serves at an
// instant, the signals that ask for a look and the rank they give it, and the dated
// rollouts of a set of flags, and the beta stage a flag's metadata names. Pure readings of the configuration, with the
// evaluations and the vouchers the caller brings: no CEL is evaluated. Keep imports
// to this module going through this barrel (module public API), never via subpaths.
export { BetaStageLabel } from './components/beta-stage-label';
export { FlagLink } from './components/flag-link';
export { FlagSignalBadges } from './components/flag-signal-badges';
export {
  type FlagEvaluation,
  readFlagEvaluations,
} from './logic/flag-evaluations';
export {
  BETA_STAGE_OPTIONS,
  BETA_STAGES,
  type BetaCopyKey,
  type BetaStage,
  type BetaStageOption,
  betaCopyOf,
  betaStageLabelKey,
  betaStageOf,
  isListedBetaStage,
  NOT_A_BETA,
  withBetaCopy,
  withBetaStage,
} from './logic/beta-stage';
export {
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
} from './logic/rollout-calendar';
export {
  disabledSourceText,
  formatCalendarDate,
  formatRolloutPercentage,
  rolloutDetails,
  sourceName,
  standingText,
} from './logic/rollout-text';
