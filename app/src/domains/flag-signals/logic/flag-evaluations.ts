import type { DashboardSummary } from '@/api-client';

export type FlagEvaluation = { count: number; since: string; ratio: number };

/** The evaluations of each flag in a summary, or null where the session may not read flags. */
export function readFlagEvaluations(summary: DashboardSummary) {
  if (!summary?.featureFlags) return null;
  const counts = summary.featureFlags.perFlag;
  const busiest = Math.max(0, ...counts.map((flag) => flag.evaluations));
  const evaluations = new Map(
    counts.map((flag) => [
      flag.slug,
      {
        count: flag.evaluations,
        since: summary.range.auditTrailFrom,
        ratio: busiest > 0 ? flag.evaluations / busiest : 0,
      },
    ]),
  );
  return {
    window: summary.range,
    evaluationOf: (slug: string) => evaluations.get(slug),
  };
}
