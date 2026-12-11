import { useSuspenseQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useCheckoutSessionsOffered } from '@/domains/billing';
import { Page } from '@/functionals/page';
import { RouteTabs } from '@/functionals/route-tabs';
import { dataModelIcons } from '@/lib/data-model-icons';
import {
  customersWithInstancesQueryOptions,
  useCustomersSectionTabs,
} from '@/domains/customer-management';
import {
  type CustomersSearch,
  DEFAULT_CUSTOMERS_SEARCH,
} from '../schemas/customers-search.schema';
import { CustomersTable } from './customer-table';
import { CustomerWatchView } from './customer-watch/customer-watch-view';
import { CustomersToolbarActions } from './customers-toolbar-actions';

type CustomersPageContentProps = {
  children?: ReactNode;
  /** Writes a change of the view, or of what the watch view reads, to the URL, which the page follows. */
  onSearchChange?: (change: Partial<CustomersSearch>) => void;
  /** What the URL holds: the view, and for the watch view its period and its level. */
  search?: CustomersSearch;
};

/**
 * The Customers page, in the view the address says: the table of the customers, or the
 * customers to watch. The title, the tabs of the section and the toolbar's actions (the
 * switch of the views, then "New Customer") are the page's, so they stay where they are
 * when the view changes; each view draws its own search, and the rest, below them.
 */
export function CustomersPageContent({
  children,
  onSearchChange,
  search = DEFAULT_CUSTOMERS_SEARCH,
}: CustomersPageContentProps) {
  const { t } = useTranslation();
  const { data: customers } = useSuspenseQuery(
    customersWithInstancesQueryOptions,
  );
  const CustomerIcon = dataModelIcons.customer;
  const tabs = useCustomersSectionTabs({
    checkoutsOffered: useCheckoutSessionsOffered(),
  });
  const actions = (
    <CustomersToolbarActions
      onViewChange={(view) => onSearchChange?.({ view })}
      view={search.view}
    />
  );

  return (
    <>
      <Page className="h-full min-h-0 overflow-hidden">
        <Page.Header>
          <Page.Leading>
            <Page.Icon>
              <CustomerIcon className="size-8 text-primary-subtle-foreground" />
            </Page.Icon>
            <Page.Heading>
              <Page.Title>{t('Pages.Customers.title')}</Page.Title>
              <Page.Subtitle>{t('Pages.Customers.subtitle')}</Page.Subtitle>
            </Page.Heading>
          </Page.Leading>
        </Page.Header>
        <RouteTabs tabs={tabs} />
        <div className="flex-1 min-h-0">
          {search.view === 'watch' ? (
            <CustomerWatchView
              actions={actions}
              onSearchChange={onSearchChange}
              search={search}
            />
          ) : (
            <CustomersTable actions={actions} customers={customers} />
          )}
        </div>
      </Page>

      {/* Dialog overlay */}
      {children}
    </>
  );
}
