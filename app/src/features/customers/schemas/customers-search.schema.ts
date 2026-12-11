import { z } from 'zod';
import {
  customersWatchSearchSchema,
  DEFAULT_WATCH_RANGE,
} from './customers-watch-search.schema';

export const CUSTOMERS_VIEWS = ['table', 'watch'] as const;

export type CustomersView = (typeof CUSTOMERS_VIEWS)[number];

/**
 * What the URL of the Customers page holds. `view` is the way the customers are shown:
 * `table` (the default, left out of the address) or `watch` (`?view=watch`), one row per
 * customer with the signals of its instances gathered, the most urgent first. The
 * period the standing is read over and the level the watch view is narrowed to
 * (`?range=`, `?level=`) are the watch view's: they travel beside it
 * (`?view=watch&range=90d&level=act`), and the table view ignores them and drops them
 * from the address. A value that reads as none falls back to the default rather than
 * failing the page.
 */
export const customersSearchSchema = customersWatchSearchSchema.extend({
  view: z.enum(CUSTOMERS_VIEWS).default('table').catch('table'),
});

export type CustomersSearch = z.output<typeof customersSearchSchema>;

export const DEFAULT_CUSTOMERS_SEARCH: CustomersSearch = {
  level: undefined,
  range: DEFAULT_WATCH_RANGE,
  view: 'table',
};

export function readCustomersSearch(search: unknown): CustomersSearch {
  return customersSearchSchema.parse(search);
}

/**
 * The search as the address should say it: nothing for the table, which is the default
 * view, and for the watch view only what is not its default (the 30 days). It is the
 * route's search middleware, so a link or a navigation that carries more is cleaned.
 */
export function normalizeCustomersSearch<T extends Partial<CustomersSearch>>(
  search: T,
): T {
  const { level, range, view, ...rest } = search;
  if (view !== 'watch') {
    return rest as T;
  }

  return {
    ...rest,
    view,
    ...(range === undefined || range === DEFAULT_WATCH_RANGE ? {} : { range }),
    ...(level === undefined ? {} : { level }),
  } as T;
}
