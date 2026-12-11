import { Eye } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  useCheckoutSessionsOffered,
  useInstancesBilling,
} from '@/domains/billing';
import {
  useCustomersSectionTabs,
  useInstancesWithRelations,
} from '@/domains/customer-management';
import {
  type CustomerLevel,
  StandingPeriodControl,
  useInstanceSignals,
  watchCustomers,
} from '@/domains/instance-signals';
import { Page } from '@/functionals/page';
import { RouteTabs } from '@/functionals/route-tabs';
import {
  type CustomersWatchSearch,
  DEFAULT_WATCH_SEARCH,
} from '../../schemas/customers-watch-search.schema';
import { toEntries } from './watch-entries';
import { WatchCounts } from './watch-counts';
import { WatchTable } from './watch-table';

type CustomerWatchPageContentProps = {
  /** Writes a change of the period or of the level to the URL, which the page follows. */
  onSearchChange?: (change: Partial<CustomersWatchSearch>) => void;
  search?: CustomersWatchSearch;
};

/**
 * The customers to watch: one row per customer, from the signals of its instances
 * gathered, the most urgent first. It reads what the list of instances reads and
 * nothing more: the instances, their subscriptions where billing is read, and the
 * standing of the dashboard summary where it is.
 */
export function CustomerWatchPageContent({
  onSearchChange,
  search = DEFAULT_WATCH_SEARCH,
}: CustomerWatchPageContentProps) {
  const { t } = useTranslation();
  const { data } = useInstancesWithRelations();
  const instances = useMemo(() => data?.instances?.items ?? [], [data]);
  const billing = useInstancesBilling();
  const signals = useInstanceSignals({ billing, range: search.range });
  const tabs = useCustomersSectionTabs({
    checkoutsOffered: useCheckoutSessionsOffered(),
  });
  const watch = useMemo(
    () => watchCustomers(instances, signals.rowOf, signals.reads),
    [instances, signals],
  );
  // The counts read every customer; the table is narrowed to the level pressed, by
  // the level that counts it.
  const entries = useMemo(
    () =>
      toEntries(
        search.level
          ? watch.rows.filter((row) => row.level === search.level)
          : watch.rows,
        signals.rowOf,
      ),
    [search.level, signals, watch.rows],
  );

  return (
    <Page className="h-full min-h-0 overflow-hidden">
      <Page.Header>
        <Page.Leading>
          <Page.Icon>
            <Eye
              aria-hidden
              className="size-8 text-primary-subtle-foreground"
            />
          </Page.Icon>
          <Page.Heading>
            <Page.Title>{t('Pages.Customers.Watch.title')}</Page.Title>
            <Page.Subtitle>{t('Pages.Customers.Watch.subtitle')}</Page.Subtitle>
          </Page.Heading>
        </Page.Leading>
      </Page.Header>
      <RouteTabs tabs={tabs} />
      <div className="mt-4 flex shrink-0 flex-col gap-3">
        {signals.standing.canChoosePeriod ? (
          <StandingPeriodControl
            isPending={signals.standing.isRefreshing}
            onChange={(range) => onSearchChange?.({ range })}
            value={search.range}
            window={signals.standing.window}
          />
        ) : null}
        <WatchCounts
          active={search.level as CustomerLevel | undefined}
          complete={watch.complete}
          counts={watch.counts}
          onChange={(level) => onSearchChange?.({ level })}
        />
      </div>
      <div className="flex-1 min-h-0">
        <WatchTable
          complete={watch.complete}
          entries={entries}
          signals={signals}
        />
      </div>
    </Page>
  );
}
