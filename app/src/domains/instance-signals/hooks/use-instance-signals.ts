import { useMemo, useState } from 'react';
import type { InstancesBilling } from '@/domains/billing';
import {
  DEFAULT_DASHBOARD_SUMMARY_RANGE,
  type DashboardSummaryRange,
  type StandingWindow,
  useDashboardSummaryAccess,
  useInstanceStandings,
} from '@/domains/instance-standing';
import {
  availableSignals,
  buildSignalRow,
  type InstanceSignalRow,
  type SignalInstance,
  type SignalKey,
  type SignalReads,
} from '../logic/signals';

/**
 * What a page that lists instances knows of their dates and their consumption.
 * Each read has two answers. Its columns exist while it is being read, with a
 * placeholder in their cells, and until it is known that it cannot be had, when
 * they are dropped without a word: `columns` and `isPending`. Its counts exist
 * once it has been read: `reads`, and `keys` for the counts that can be shown.
 */
export type InstanceSignals = {
  /** Today, read once when the page opened. */
  now: Date;
  billing: { columns: boolean; isPending: boolean };
  standing: {
    columns: boolean;
    isPending: boolean;
    /** The window the standing was read over, once it has been. */
    window: StandingWindow | null;
    /**
     * Whether the session may read the summary, so whether the period can be
     * chosen: it does not depend on a period having been read, so the control
     * stays where it is when a period is being read or its read fails.
     */
    canChoosePeriod: boolean;
    /** True while another period is being read and the readings are the previous one's. */
    isRefreshing: boolean;
  };
  reads: SignalReads;
  keys: SignalKey[];
  rowOf: (instance: SignalInstance) => InstanceSignalRow;
};

/**
 * The signals of the instances of a page, from the subscriptions the page already
 * reads (`useInstancesBilling`, passed in) and the standing of the dashboard
 * summary of `range` (`useInstanceStandings`): 30 days unless the page says
 * otherwise, so that the summary is the dashboard's own cache entry.
 *
 * The term of an instance is its own and needs neither read. A session that may
 * read neither billing nor the summary still has it.
 */
export function useInstanceSignals({
  billing,
  range = DEFAULT_DASHBOARD_SUMMARY_RANGE,
}: {
  billing: InstancesBilling;
  range?: DashboardSummaryRange;
}): InstanceSignals {
  const standings = useInstanceStandings(range);
  const access = useDashboardSummaryAccess();
  // Today does not move under a page: columns that sort on a date would reorder.
  const [now] = useState(() => new Date(Date.now()));

  return useMemo(() => {
    const ready = standings.status === 'ready';
    const reads: SignalReads = {
      billing: billing.available && !billing.isPending,
      standing: ready,
    };
    // Weak, on the instance as the list holds it: a row is read again for an
    // instance the list gave again changed, and not for the others.
    const rows = new WeakMap<SignalInstance, InstanceSignalRow>();

    return {
      now,
      billing: { columns: billing.available, isPending: billing.isPending },
      standing: {
        // The token is read before the summary is asked for: a session that
        // cannot read it never sees the columns come and go.
        canChoosePeriod: access.allowed,
        columns: ready || (standings.status === 'pending' && access.allowed),
        isPending: standings.status === 'pending',
        isRefreshing: ready && standings.isRefreshing,
        window: ready ? standings.window : null,
      },
      reads,
      keys: availableSignals(reads),
      rowOf: (instance) => {
        const known = rows.get(instance);
        if (known) {
          return known;
        }
        const row = buildSignalRow(instance, {
          now,
          reading: ready ? standings.readingOf(instance.slug) : null,
          subscription: billing.summaryOf(instance.slug),
        });
        rows.set(instance, row);

        return row;
      },
    };
  }, [access.allowed, billing, now, standings]);
}
