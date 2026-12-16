// The dated and the consumption signals of an instance, for the pages that show
// instances beside them: the end of the license term, the end of a trial, the
// next due date of a subscription, the standing and the last activity, the
// counts a list shows over them, and the figures of a customer's page. They are
// read from what the console already reads (the instance, its subscription in
// `@/domains/billing`, its standing in `@/domains/instance-standing`). Keep
// imports to this module going through this barrel (module public API), never
// via subpaths.
export { EmptyCell } from './components/empty-cell';
export { HeadlineMeter } from './components/headline-meter';
export {
  LastActivityText,
  NoActivityInWindow,
} from './components/last-activity-text';
export { SignalBadges } from './components/signal-badges';
export { StandingPeriodControl } from './components/standing-period-control';
export { TermEndCell } from './components/term-end-cell';
export {
  type InstanceSignals,
  useDistanceFrom,
  useDistanceText,
  useInstanceSignals,
} from './hooks';
export {
  type CustomerFigures,
  customerFigures,
} from './logic/customer-figures';
export {
  CUSTOMER_LEVELS,
  type CustomerLevel,
  type CustomerSignal,
  type CustomerWatch,
  type CustomerWatchRow,
  instanceWatchSignals,
  isCustomerLevel,
  STATUS_SEVERITY,
  WATCH_SIGNAL_KINDS,
  WATCH_SIGNAL_TONE,
  type WatchInstance,
  type WatchSignalKind,
  type WatchTone,
  watchCustomers,
} from './logic/customer-watch';
export { calendarDaysBetween, SOON_DAYS } from './logic/days';
export { formatUtcDay, formatUtcMoment } from './logic/format';
export {
  availableSignals,
  buildSignalRow,
  countSignal,
  type InstanceSignalRow,
  isSignalKey,
  matchesSignal,
  SIGNAL_KEYS,
  type SignalInstance,
  type SignalKey,
  type SignalReads,
  TERM_FACETS,
  type TermFacet,
  termFacetOf,
} from './logic/signals';
export {
  dateSortKey,
  type NextDue,
  nextDueOf,
  type RunningTrial,
  runningTrialOf,
  type SubscriptionSummary,
} from './logic/subscription-dates';
export { type InstanceTerm, termOf, termSortKey } from './logic/term';
