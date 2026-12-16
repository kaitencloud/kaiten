import { z } from 'zod';
import { DASHBOARD_SUMMARY_RANGES } from '@/domains/instance-standing';
import { SIGNAL_FILTERS } from '@/domains/flag-signals';

/** Old or invalid addresses still open the default catalogue. */
export const featureFlagsSearchSchema = z
  .object({
    view: z.enum(['list', 'table', 'calendar']).default('table').catch('table'),
    range: z.enum(DASHBOARD_SUMMARY_RANGES).default('30d').catch('30d'),
    signal: z.enum(SIGNAL_FILTERS).optional().catch(undefined),
    state: z
      .enum(['running', 'scheduled', 'complete'])
      .optional()
      .catch(undefined),
  })
  .transform((search) =>
    search.view === 'calendar'
      ? { ...search, range: undefined, signal: undefined }
      : { ...search, state: undefined },
  );

export type FeatureFlagsSearch = z.output<typeof featureFlagsSearchSchema>;
export type FeatureFlagsSearchInput = z.input<typeof featureFlagsSearchSchema>;

export function readFeatureFlagsSearch(search: unknown): FeatureFlagsSearch {
  return featureFlagsSearchSchema.parse(search);
}
