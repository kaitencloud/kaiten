import type { Entitlement } from '@/api-client';
import { getMaximumAllowedUsage } from './entitlement-enforcement';

const DAY_MS = 86_400_000;
/** A daily pace needs at least one complete day of the window. */
export const MIN_ELAPSED_MS = DAY_MS;

export type UsageProjectionInput = {
  used: number;
  limit: number | null | undefined;
  limitCapExceededOveragePercent?: number | null;
  /** An already computed ceiling, for consumers such as credit pools. */
  maximum?: number | null;
  aggregationMethod?: Entitlement['aggregationMethod'] | null;
  windowStart?: string | null;
  windowEnd?: string | null;
  now: number;
};

export type UsageCrossing =
  | { kind: 'REACHED' }
  | { kind: 'ON'; at: string; daysBeforeReset: number }
  | { kind: 'AFTER_RESET' };

export type NoUsageProjectionReason =
  | 'unlimited'
  | 'lifetime'
  | 'not-additive'
  | 'window-ended'
  | 'invalid-window'
  | 'too-early'
  | 'unused';

export type UsageProjection =
  | { kind: 'none'; reason: NoUsageProjectionReason }
  | {
      kind: 'pace';
      perDay: number;
      grant: UsageCrossing;
      ceiling: UsageCrossing | null;
      resetsAt: string;
    };

const maximumOf = (input: UsageProjectionInput) =>
  input.maximum === undefined
    ? getMaximumAllowedUsage(input.limit, input.limitCapExceededOveragePercent)
    : input.maximum;

function crossing(
  used: number,
  threshold: number,
  perDay: number,
  now: number,
  end: number,
): UsageCrossing {
  if (used >= threshold) return { kind: 'REACHED' };
  const at = now + ((threshold - used) / perDay) * DAY_MS;
  return at >= end
    ? { kind: 'AFTER_RESET' }
    : {
        kind: 'ON',
        at: new Date(at).toISOString(),
        daysBeforeReset: Math.floor((end - at) / DAY_MS),
      };
}

/** Linear average over the supplied window, never a time-series forecast. Pure: the caller owns the clock. */
export function projectUsage(input: UsageProjectionInput): UsageProjection {
  const none = (reason: NoUsageProjectionReason): UsageProjection => ({
    kind: 'none',
    reason,
  });
  const maximum = maximumOf(input);
  const { limit, used, now, windowStart, windowEnd, aggregationMethod } = input;
  if (limit == null || limit < 0 || maximum == null) return none('unlimited');
  if (!windowStart || !windowEnd) return none('lifetime');
  const start = Date.parse(windowStart);
  const end = Date.parse(windowEnd);
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end <= start ||
    !Number.isFinite(now)
  )
    return none('invalid-window');
  // An expired window reads zero until another report; its figure is not a pace.
  if (now >= end) return none('window-ended');
  if (aggregationMethod !== 'SUM' && aggregationMethod !== 'COUNT')
    return none('not-additive');
  const elapsed = now - start;
  if (elapsed < MIN_ELAPSED_MS) return none('too-early');
  if (!Number.isFinite(used) || used <= 0) return none('unused');
  const perDay = used / (elapsed / DAY_MS);
  return {
    kind: 'pace',
    perDay,
    grant: crossing(used, limit, perDay, now, end),
    ceiling: maximum > limit ? crossing(used, maximum, perDay, now, end) : null,
    resetsAt: new Date(end).toISOString(),
  };
}

export type UsageOutlook =
  | { kind: 'none'; reason: NoUsageProjectionReason }
  | { kind: 'reached'; target: 'grant' | 'ceiling'; overBy: number }
  | {
      kind: 'pace';
      target: 'grant' | 'ceiling';
      crossing: UsageCrossing;
      ceilingAfterGrant: UsageCrossing | null;
    };

/** The next wall: grant first, then tolerance; a reached wall is a fact, not a forecast. */
export function getUsageOutlook(input: UsageProjectionInput): UsageOutlook {
  const projection = projectUsage(input);
  // Never draw a fact from an expired window. Lifetime counters can still be on their wall.
  if (
    projection.kind === 'none' &&
    ['unlimited', 'window-ended', 'invalid-window'].includes(projection.reason)
  )
    return projection;
  const maximum = maximumOf(input);
  if (maximum !== null && input.used >= maximum)
    return {
      kind: 'reached',
      target: maximum > (input.limit ?? maximum) ? 'ceiling' : 'grant',
      overBy: input.used - maximum,
    };
  if (projection.kind === 'none') return projection;
  if (projection.ceiling && input.used > (input.limit ?? 0)) {
    return {
      kind: 'pace',
      target: 'ceiling',
      crossing: projection.ceiling,
      ceilingAfterGrant: null,
    };
  }
  return {
    kind: 'pace',
    target: 'grant',
    crossing: projection.grant,
    ceilingAfterGrant:
      projection.grant.kind !== 'AFTER_RESET' ? projection.ceiling : null,
  };
}
