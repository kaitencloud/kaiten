import { z } from 'zod';
import { SIGNAL_KEYS } from '@/domains/instance-signals';
import {
  DASHBOARD_SUMMARY_RANGES,
  DEFAULT_DASHBOARD_SUMMARY_RANGE,
} from '@/domains/instance-standing';

export const DEFAULT_INSTANCES_RANGE = DEFAULT_DASHBOARD_SUMMARY_RANGE;

/**
 * What the URL of the list of instances holds: the period the standing is read
 * over (`?range=7d|30d|90d`, 30 days when absent, so that the dashboard's own
 * summary is the one read) and the count the list is narrowed to
 * (`?signal=expired|soon|trial|pastDue|atLimit|watch|silent`). A value that
 * reads as neither falls back to the default rather than failing the page; the
 * route leaves the default period out of the address.
 */
export const instancesSearchSchema = z.object({
  range: z
    .enum(DASHBOARD_SUMMARY_RANGES)
    .default(DEFAULT_INSTANCES_RANGE)
    .catch(DEFAULT_INSTANCES_RANGE),
  signal: z.enum(SIGNAL_KEYS).optional().catch(undefined),
});

export type InstancesSearch = z.output<typeof instancesSearchSchema>;

export const DEFAULT_INSTANCES_SEARCH: InstancesSearch = {
  range: DEFAULT_INSTANCES_RANGE,
  signal: undefined,
};

export function readInstancesSearch(search: unknown): InstancesSearch {
  return instancesSearchSchema.parse(search);
}
