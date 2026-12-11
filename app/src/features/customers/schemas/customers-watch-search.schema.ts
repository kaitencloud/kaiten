import { z } from 'zod';
import { CUSTOMER_LEVELS } from '@/domains/instance-signals';
import {
  DASHBOARD_SUMMARY_RANGES,
  DEFAULT_DASHBOARD_SUMMARY_RANGE,
} from '@/domains/instance-standing';

export const DEFAULT_WATCH_RANGE = DEFAULT_DASHBOARD_SUMMARY_RANGE;

/**
 * What the URL of the customers to watch holds: the period the standing is read
 * over (`?range=7d|30d|90d`, 30 days when absent, so that the dashboard's own summary
 * is the one read) and the level the list is narrowed to (`?level=act|look|calm`).
 * A value that reads as neither falls back to the default rather than failing the
 * page; the route leaves the default period out of the address.
 */
export const customersWatchSearchSchema = z.object({
  level: z.enum(CUSTOMER_LEVELS).optional().catch(undefined),
  range: z
    .enum(DASHBOARD_SUMMARY_RANGES)
    .default(DEFAULT_WATCH_RANGE)
    .catch(DEFAULT_WATCH_RANGE),
});

export type CustomersWatchSearch = z.output<typeof customersWatchSearchSchema>;

export const DEFAULT_WATCH_SEARCH: CustomersWatchSearch = {
  level: undefined,
  range: DEFAULT_WATCH_RANGE,
};

export function readCustomersWatchSearch(
  search: unknown,
): CustomersWatchSearch {
  return customersWatchSearchSchema.parse(search);
}
