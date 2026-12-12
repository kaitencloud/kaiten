import { projectUsage, type UsageCrossing } from '@/domains/entitlement-usage';

export { MIN_ELAPSED_MS } from '@/domains/entitlement-usage';
export type ProjectionInput = {
  consumed: number;
  /** Open holds, counted as if they were committed. */
  reserved: number;
  limit: number;
  maximum: number | null;
  windowStart?: string | null;
  windowEnd?: string | null;
  now: number;
};
export type Crossing = UsageCrossing;
export type Projection = {
  perDay: number;
  included: Crossing;
  maximum: Crossing | null;
  resetsAt: string;
};

/** Credit pools use the same window average, including their open holds. */
export function projectPool(input: ProjectionInput): Projection | null {
  const projection = projectUsage({
    ...input,
    used: input.consumed + input.reserved,
    aggregationMethod: 'SUM',
  });
  return projection.kind === 'none'
    ? null
    : {
        perDay: projection.perDay,
        included: projection.grant,
        maximum: projection.ceiling,
        resetsAt: projection.resetsAt,
      };
}
