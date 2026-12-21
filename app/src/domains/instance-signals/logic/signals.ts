import type { InstanceReading } from '@/domains/instance-standing';
import {
  type NextDue,
  nextDueOf,
  type RunningTrial,
  runningTrialOf,
  type SubscriptionSummary,
} from './subscription-dates';
import { type InstanceTerm, termOf } from './term';

/** What the signals of an instance are read from: its slug and the end of its license term. */
export type SignalInstance = {
  slug: string;
  endLicenseDate?: string | null;
};

/**
 * What one instance says about its dates and its consumption. The term is the
 * instance's own. The trial and the next due date come from the subscription
 * and are null when billing was not read, or for an instance nobody subscribed.
 * The standing is null when the summary was not read, and for an instance it
 * does not list (created since).
 */
export type InstanceSignalRow = {
  instanceSlug: string;
  term: InstanceTerm;
  trial: RunningTrial | null;
  nextDue: NextDue | null;
  standing: InstanceReading | null;
};

export function buildSignalRow(
  instance: SignalInstance,
  sources: {
    now: Date;
    subscription: SubscriptionSummary | null;
    reading: InstanceReading | null;
  },
): InstanceSignalRow {
  return {
    instanceSlug: instance.slug,
    term: termOf(instance.endLicenseDate, sources.now),
    trial: runningTrialOf(sources.subscription, sources.now),
    nextDue: nextDueOf(sources.subscription),
    standing: sources.reading,
  };
}

/** The four states of a term, for a filter: over, ending within 30 days, further off, or with no end. */
export const TERM_FACETS = ['expired', 'soon', 'later', 'open'] as const;
export type TermFacet = (typeof TERM_FACETS)[number];

export function termFacetOf(row: InstanceSignalRow): TermFacet {
  const { term } = row;
  if (term.kind === 'future') {
    return term.soon ? 'soon' : 'later';
  }

  return term.kind;
}

/** The counts a list of instances shows, in the order it shows them. */
export const SIGNAL_KEYS = [
  'expired',
  'soon',
  'trial',
  'pastDue',
  'atLimit',
  'watch',
  'silent',
] as const;

export type SignalKey = (typeof SIGNAL_KEYS)[number];

export const isSignalKey = (value: unknown): value is SignalKey =>
  SIGNAL_KEYS.includes(value as SignalKey);

/**
 * One predicate for each signal, which counts and filters alike, so that a count
 * and the rows it filters to are always the same set.
 */
const PREDICATES: Record<SignalKey, (row: InstanceSignalRow) => boolean> = {
  expired: (row) => termFacetOf(row) === 'expired',
  soon: (row) => termFacetOf(row) === 'soon',
  trial: (row) => row.trial !== null,
  pastDue: (row) => row.nextDue?.kind === 'pastDue',
  atLimit: (row) => row.standing?.standing === 'atLimit',
  watch: (row) => row.standing?.standing === 'watch',
  silent: (row) => row.standing?.standing === 'silent',
};

export const matchesSignal = (row: InstanceSignalRow, key: SignalKey) =>
  PREDICATES[key](row);

/** What a signal is read from, so that one whose read is missing has nothing to count. */
const SOURCES: Record<SignalKey, 'instance' | 'billing' | 'standing'> = {
  expired: 'instance',
  soon: 'instance',
  trial: 'billing',
  pastDue: 'billing',
  atLimit: 'standing',
  watch: 'standing',
  silent: 'standing',
};

/** The reads that are in, the ones a signal can be counted from. */
export type SignalReads = { billing: boolean; standing: boolean };

/** The signals that can be counted: a signal whose read is missing is left out. */
export function availableSignals(reads: SignalReads): SignalKey[] {
  return SIGNAL_KEYS.filter((key) => {
    const source = SOURCES[key];

    return source === 'instance' || reads[source];
  });
}

export const countSignal = (
  rows: readonly InstanceSignalRow[],
  key: SignalKey,
) => rows.filter((row) => matchesSignal(row, key)).length;
