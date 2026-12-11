import { z } from 'zod';
import { DASHBOARD_SUMMARY_RANGES } from '@/domains/instance-standing';
import { SIGNAL_FILTERS } from '../logic/flag-signals';

/** Old or invalid addresses still open the default catalogue. */
export const featureFlagsSearchSchema = z.object({
  view: z.enum(['list', 'table']).default('table').catch('table'),
  range: z.enum(DASHBOARD_SUMMARY_RANGES).default('30d').catch('30d'),
  signal: z.enum(SIGNAL_FILTERS).optional().catch(undefined),
});

export type FeatureFlagsSearch = z.output<typeof featureFlagsSearchSchema>;
export type FeatureFlagsSearchInput = z.input<typeof featureFlagsSearchSchema>;

export function readFeatureFlagsSearch(search: unknown): FeatureFlagsSearch {
  return featureFlagsSearchSchema.parse(search);
}
