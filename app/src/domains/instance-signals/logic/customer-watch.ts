import type { InstanceStatus } from '@/domains/customer-management';
import {
  type InstanceReading,
  lastActivityAt,
  STANDING_ORDER,
} from '@/domains/instance-standing';
import { customerFigures } from './customer-figures';
import {
  type InstanceSignalRow,
  matchesSignal,
  type SignalInstance,
  type SignalReads,
} from './signals';
import type { InstanceTerm } from './term';

/**
 * Which facts of an instance are signals of its customer, and how a customer's
 * signals say what to do with it.
 *
 * Three things here are product choices, not facts the data gives. Each is in one
 * place below, so that it can be changed in one edit:
 *
 * - which facts are signals, and the tone of each (`WATCH_SIGNAL_TONE`). An
 *   instance with no deployment zone is one, though a zone is optional in Kaiten;
 *   a trial running is one that asks for a look, not an action;
 * - the order of the statuses (`STATUS_SEVERITY`): Kaiten's status enum has no
 *   severity, and a MAINTENANCE is shown on the customer's row and never counted
 *   as a signal, where the dashboard counts every status but HEALTHY among the
 *   instances not healthy;
 * - the three levels of a customer (`levelOf`): Kaiten has no such word.
 *
 * The lifecycle stage of an instance is not a signal: it is free text (trial,
 * active, at risk and churned are only suggested), so "at risk" cannot be
 * recognised reliably.
 */

/** The facts that are signals, in the order a customer's row lists them: those to act on first. */
export const WATCH_SIGNAL_KINDS = [
  'incident',
  'atLimit',
  'pastDue',
  'termExpired',
  'degraded',
  'watch',
  'silent',
  'termSoon',
  'trial',
  'archivedVersion',
  'noZone',
] as const;

export type WatchSignalKind = (typeof WATCH_SIGNAL_KINDS)[number];

/** What a signal calls for: an action, or a look. */
export type WatchTone = 'act' | 'look';

/** A product choice: which signals call for an action and which for a look. */
export const WATCH_SIGNAL_TONE: Record<WatchSignalKind, WatchTone> = {
  incident: 'act',
  atLimit: 'act',
  pastDue: 'act',
  termExpired: 'act',
  degraded: 'look',
  watch: 'look',
  silent: 'look',
  termSoon: 'look',
  trial: 'look',
  archivedVersion: 'look',
  noZone: 'look',
};

/**
 * A product choice: the worst status first. MAINTENANCE is planned work, so it
 * stands above a plain HEALTHY only.
 */
export const STATUS_SEVERITY: readonly InstanceStatus[] = [
  'INCIDENT',
  'DEGRADED',
  'MAINTENANCE',
  'HEALTHY',
];

/** The level of a customer: to act on, to look at, or nothing to report. */
export type CustomerLevel = 'act' | 'look' | 'calm';

/** The levels in the order of urgency. */
export const CUSTOMER_LEVELS = ['act', 'look', 'calm'] as const;

export const isCustomerLevel = (value: unknown): value is CustomerLevel =>
  CUSTOMER_LEVELS.includes(value as CustomerLevel);

/** A product choice: one signal to act on makes the customer one to act on; else one to look at makes it one to look at. */
function levelOf(act: number, look: number): CustomerLevel {
  return act > 0 ? 'act' : look > 0 ? 'look' : 'calm';
}

/** What the roll-up reads of an instance, beyond its signals. */
export type WatchInstance = SignalInstance & {
  name: string;
  customer: { slug: string; name: string };
  /** Reads as HEALTHY when the API sends none. */
  status?: InstanceStatus | null;
  deploymentZoneId?: string | null;
  license: { lifecycleState?: string | null };
};

/** One signal of a customer, and the instances that raise it. */
export type CustomerSignal<T> = {
  kind: WatchSignalKind;
  tone: WatchTone;
  instances: T[];
};

export type CustomerWatchRow<T extends WatchInstance> = {
  customer: { slug: string; name: string };
  instances: T[];
  level: CustomerLevel;
  /** The signals raised, in `WATCH_SIGNAL_KINDS` order: those to act on first. */
  signals: CustomerSignal<T>[];
  /** How many (instance, signal) pairs call for an action, and for a look: what customers are ordered by. */
  weight: { act: number; look: number };
  /** The worst status of its instances, a MAINTENANCE included (shown, never counted). */
  worstStatus: InstanceStatus;
  /** The worst standing of its instances; null when none has one (the summary was not read, or lists none of them). */
  worstStanding: { instance: T; reading: InstanceReading } | null;
  /** The instance whose term ends first, over or not; null when no instance has an end date. */
  nearestTerm: {
    instance: T;
    term: Exclude<InstanceTerm, { kind: 'open' }>;
  } | null;
  /** The latest report or read of any instance inside the window; null when there is none there. */
  lastActivity: { at: string; instance: T } | null;
  /** Whether any instance has a standing: only then is "nothing in the window" something known. */
  hasStanding: boolean;
};

export type CustomerWatch<T extends WatchInstance> = {
  /** Every customer with an instance, the most urgent first. */
  rows: CustomerWatchRow<T>[];
  counts: Record<CustomerLevel, number>;
  /**
   * Whether every read a signal comes from is in. When one is missing, a customer
   * with no signal has "no known signal", not "nothing to report".
   */
  complete: boolean;
};

const FACTS: Record<
  WatchSignalKind,
  (instance: WatchInstance, row: InstanceSignalRow) => boolean
> = {
  incident: (instance) => instance.status === 'INCIDENT',
  degraded: (instance) => instance.status === 'DEGRADED',
  atLimit: (_, row) => matchesSignal(row, 'atLimit'),
  watch: (_, row) => matchesSignal(row, 'watch'),
  silent: (_, row) => matchesSignal(row, 'silent'),
  pastDue: (_, row) => matchesSignal(row, 'pastDue'),
  termExpired: (_, row) => matchesSignal(row, 'expired'),
  termSoon: (_, row) => matchesSignal(row, 'soon'),
  trial: (_, row) => matchesSignal(row, 'trial'),
  archivedVersion: (instance) => instance.license.lifecycleState === 'ARCHIVED',
  noZone: (instance) => !instance.deploymentZoneId,
};

/** The signals one instance raises, in the order of `WATCH_SIGNAL_KINDS`. */
export function instanceWatchSignals(
  instance: WatchInstance,
  row: InstanceSignalRow,
): WatchSignalKind[] {
  return WATCH_SIGNAL_KINDS.filter((kind) => FACTS[kind](instance, row));
}

const statusOf = (instance: WatchInstance): InstanceStatus =>
  instance.status ?? 'HEALTHY';

function worstStandingOf<T extends WatchInstance>(
  instances: readonly T[],
  rowOf: (instance: T) => InstanceSignalRow,
) {
  const known = instances.flatMap((instance) => {
    const reading = rowOf(instance).standing;

    return reading ? [{ instance, reading }] : [];
  });
  const rank = (entry: (typeof known)[number]) =>
    STANDING_ORDER.indexOf(entry.reading.standing);

  // Among equals the fuller meter speaks for the customer.
  return (
    [...known].sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (b.reading.headline?.ratio ?? -1) - (a.reading.headline?.ratio ?? -1),
    )[0] ?? null
  );
}

function lastActivityOf<T extends WatchInstance>(
  instances: readonly T[],
  rowOf: (instance: T) => InstanceSignalRow,
) {
  const dated = instances.flatMap((instance) => {
    const reading = rowOf(instance).standing;
    const at = reading ? lastActivityAt(reading) : null;

    return at === null ? [] : [{ at, instance }];
  });

  return (
    [...dated].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] ?? null
  );
}

function rowOfCustomer<T extends WatchInstance>(
  instances: T[],
  rowOf: (instance: T) => InstanceSignalRow,
  reads: SignalReads,
): CustomerWatchRow<T> {
  const rows = new Map(
    instances.map((instance) => [instance, rowOf(instance)]),
  );
  const signals = WATCH_SIGNAL_KINDS.flatMap((kind): CustomerSignal<T>[] => {
    const raising = instances.filter((instance) =>
      FACTS[kind](instance, rows.get(instance) as InstanceSignalRow),
    );

    return raising.length > 0
      ? [{ instances: raising, kind, tone: WATCH_SIGNAL_TONE[kind] }]
      : [];
  });
  const weightOf = (tone: WatchTone) =>
    signals
      .filter((signal) => signal.tone === tone)
      .reduce((sum, signal) => sum + signal.instances.length, 0);
  const weight = { act: weightOf('act'), look: weightOf('look') };
  const statuses = instances.map(statusOf);
  const { nearestTerm } = customerFigures(instances, rowOf, reads);
  const worstStanding = worstStandingOf(instances, rowOf);

  return {
    customer: instances[0]?.customer as { slug: string; name: string },
    hasStanding: worstStanding !== null,
    instances,
    lastActivity: lastActivityOf(instances, rowOf),
    level: levelOf(weight.act, weight.look),
    nearestTerm,
    signals,
    weight,
    worstStanding,
    worstStatus:
      STATUS_SEVERITY.find((status) => statuses.includes(status)) ?? 'HEALTHY',
  };
}

/** The customers, the most urgent first: by level, then by what calls for an action, then for a look, then by name. */
const byUrgency = <T extends WatchInstance>(
  a: CustomerWatchRow<T>,
  b: CustomerWatchRow<T>,
) =>
  CUSTOMER_LEVELS.indexOf(a.level) - CUSTOMER_LEVELS.indexOf(b.level) ||
  b.weight.act - a.weight.act ||
  b.weight.look - a.weight.look ||
  a.customer.name.localeCompare(b.customer.name) ||
  a.customer.slug.localeCompare(b.customer.slug);

/**
 * One row per customer that has an instance, from the signals of its instances
 * gathered. Nothing is read beyond what the list of instances reads: this is a
 * group-by over `rowOf` (`useInstanceSignals`). A signal whose read is missing is
 * not raised, and `complete` says so; an instance the summary does not list has no
 * standing, raises no consumption signal and does not make its customer silent.
 */
export function watchCustomers<T extends WatchInstance>(
  instances: readonly T[],
  rowOf: (instance: T) => InstanceSignalRow,
  reads: SignalReads,
): CustomerWatch<T> {
  const byCustomer = new Map<string, T[]>();
  for (const instance of instances) {
    byCustomer.set(instance.customer.slug, [
      ...(byCustomer.get(instance.customer.slug) ?? []),
      instance,
    ]);
  }
  const rows = [...byCustomer.values()]
    .map((own) => rowOfCustomer(own, rowOf, reads))
    .sort(byUrgency);
  const counts: Record<CustomerLevel, number> = { act: 0, calm: 0, look: 0 };
  for (const row of rows) {
    counts[row.level] += 1;
  }

  return { complete: reads.billing && reads.standing, counts, rows };
}
