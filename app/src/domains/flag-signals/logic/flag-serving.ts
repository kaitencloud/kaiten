import type {
  DefaultVariant,
  FeatureFlag,
  RolloutDate,
  Targetings,
} from '@/api-client';

export type DatedRollout = Pick<RolloutDate, 'start' | 'end'>;
export type VariantShare = { variant: string; percent: number };
export type RolloutState = 'scheduled' | 'running' | 'complete';
export type VariantSource = DefaultVariant | NonNullable<Targetings>[number];
export type FlagServing =
  | { kind: 'single'; variant: string }
  | { kind: 'split'; shares: VariantShare[] }
  | {
      kind: 'dated';
      state: RolloutState;
      percentage: number;
      shares: VariantShare[];
      rollout: DatedRollout;
    };

const clampPercentage = (value: number) => Math.max(0, Math.min(100, value));

/** The end variant's interpolated percentage, not its share outside the dates. */
export function rolloutPercentageAt(
  { start, end }: DatedRollout,
  now: Date,
): number {
  const from = Date.parse(start.date);
  const to = Date.parse(end.date);
  const instant = now.getTime();
  if (instant < from) return clampPercentage(start.percentage);
  if (instant > to || from === to) return clampPercentage(end.percentage);
  return clampPercentage(
    start.percentage +
      ((end.percentage - start.percentage) * (instant - from)) / (to - from),
  );
}

/** Both boundary instants are running, as in ResolveRolloutDate. */
export function rolloutStateAt(
  { start, end }: DatedRollout,
  now: Date,
): RolloutState {
  if (now.getTime() < Date.parse(start.date)) return 'scheduled';
  if (now.getTime() > Date.parse(end.date)) return 'complete';
  return 'running';
}

export function rolloutServedAt(rollout: DatedRollout, now: Date) {
  const state = rolloutStateAt(rollout, now);
  const percentage = rolloutPercentageAt(rollout, now);
  const { start, end } = rollout;
  let shares: VariantShare[];
  if (state === 'scheduled') {
    shares = [{ variant: start.variant, percent: 100 }];
  } else if (state === 'complete' || start.variant === end.variant) {
    // After the end, the end variant is unconditional, even at an end percentage below 100.
    shares = [{ variant: end.variant, percent: 100 }];
  } else {
    shares = [
      { variant: start.variant, percent: 100 - percentage },
      { variant: end.variant, percent: percentage },
    ].filter((share) => share.percent > 0);
  }
  return { state, percentage, shares };
}

/** The served share of the end variant, including the unconditional boundary paths. */
export function rolloutEndShareAt(rollout: DatedRollout, now: Date): number {
  return (
    rolloutServedAt(rollout, now).shares.find(
      (share) => share.variant === rollout.end.variant,
    )?.percent ?? 0
  );
}

/** Inverts the ramp, not the unconditional jump after its end. Flat or invalid ramps have no crossing. */
export function dateAtPercentage(
  { start, end }: DatedRollout,
  percent: number,
): Date | null {
  const from = Date.parse(start.date);
  const to = Date.parse(end.date);
  if (
    !Number.isFinite(from) ||
    !Number.isFinite(to) ||
    to <= from ||
    !Number.isFinite(percent) ||
    percent < 0 ||
    percent > 100 ||
    start.variant === end.variant ||
    start.percentage === end.percentage ||
    percent <
      Math.min(
        clampPercentage(start.percentage),
        clampPercentage(end.percentage),
      ) ||
    percent >
      Math.max(
        clampPercentage(start.percentage),
        clampPercentage(end.percentage),
      )
  )
    return null;
  // Clamping can make the first share a plateau; its first instant is the start.
  if (percent === clampPercentage(start.percentage)) return new Date(from);
  const at =
    from +
    ((percent - start.percentage) / (end.percentage - start.percentage)) *
      (to - from);
  return Number.isFinite(at) ? new Date(at) : null;
}

/** Positive weights only, normalised and walked in the server's name order. */
export function distributionShares(
  distribution: Readonly<Record<string, number>>,
): VariantShare[] {
  const entries = Object.entries(distribution)
    .filter(([, weight]) => weight > 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  return entries.map(([variant, weight]) => ({
    variant,
    percent: (100 * weight) / total,
  }));
}

export function servingAt(source: VariantSource, now: Date): FlagServing {
  switch (source.type) {
    case 'basic':
      return {
        kind: 'single',
        variant: 'variant' in source ? source.variant : source.value,
      };
    case 'rollout_percentage':
      return { kind: 'split', shares: distributionShares(source.distribution) };
    case 'rollout_date':
      return {
        kind: 'dated',
        ...rolloutServedAt(source, now),
        rollout: source,
      };
  }
}

/** Potential use over a source's lifetime, not a CEL match or an evaluation. */
export function variantsServedBy(source: VariantSource): string[] {
  switch (source.type) {
    case 'basic':
      return ['variant' in source ? source.variant : source.value];
    case 'rollout_percentage':
      return distributionShares(source.distribution).map(
        (share) => share.variant,
      );
    case 'rollout_date':
      return [...new Set([source.start.variant, source.end.variant])];
  }
}

/** Ordered conditional outcomes, followed by the default; never evaluates CEL. */
export function flagLadder(flag: FeatureFlag, now: Date) {
  return {
    evaluated: flag.enabled,
    rungs: (flag.targetings ?? []).map((rule, index) => ({
      position: index + 1,
      rule,
      serving: servingAt(rule, now),
      evaluated: flag.enabled,
      skipped:
        rule.type === 'rollout_percentage' &&
        distributionShares(rule.distribution).length === 0,
    })),
    fallback: servingAt(flag.default_variant, now),
  };
}
