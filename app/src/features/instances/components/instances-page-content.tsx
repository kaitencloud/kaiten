import { Button } from '@/components/ui/button';
import { Link } from '@tanstack/react-router';
import { DatabaseZap } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Page } from '@/functionals/page';
import { FilterTableLayout } from '@/functionals/table';
import { RouteTabs } from '@/functionals/route-tabs';
import {
  useCheckoutSessionsOffered,
  useInstancesBilling,
} from '@/domains/billing';
import {
  useCustomersSectionTabs,
  useInstancesWithRelations,
} from '@/domains/customer-management';
import {
  type SignalKey,
  StandingPeriodControl,
  useInstanceSignals,
} from '@/domains/instance-signals';
import { dataModelIcons } from '@/lib/data-model-icons';
import {
  DEFAULT_INSTANCES_SEARCH,
  type InstancesSearch,
} from '../schemas/instances-search.schema';
import { SignalCounts } from './instance-signals/signal-counts';
import { InstancesTable } from './instance-table';

type InstancesPageContentProps = {
  children?: ReactNode;
  /** Writes a change of the period or of the count to the URL, which the page follows. */
  onSearchChange?: (change: Partial<InstancesSearch>) => void;
  /** What the URL holds: the period of the standing, and the count the list is narrowed to. */
  search?: InstancesSearch;
};

export function InstancesPageContent({
  children,
  onSearchChange,
  search = DEFAULT_INSTANCES_SEARCH,
}: InstancesPageContentProps) {
  const { data } = useInstancesWithRelations();
  const instances = data?.instances?.items ?? [];
  // The Billing column: asked for only when billing is on and the session may read it.
  const billing = useInstancesBilling();
  // The dates and the standing of each instance, from what the list already reads
  // and the dashboard summary of the period.
  const signals = useInstanceSignals({ billing, range: search.range });
  // A count whose read is missing is not drawn, and narrows nothing.
  const activeSignal = signals.keys.includes(search.signal as SignalKey)
    ? search.signal
    : undefined;
  const { t } = useTranslation();
  const InstanceIcon = dataModelIcons.instance;
  const tabs = useCustomersSectionTabs({
    checkoutsOffered: useCheckoutSessionsOffered(),
  });

  return (
    <>
      <Page className="h-full min-h-0 overflow-hidden">
        <Page.Header>
          <Page.Leading>
            <Page.Icon>
              <InstanceIcon className="size-8 text-primary-subtle-foreground" />
            </Page.Icon>
            <Page.Heading>
              <Page.Title>{t('Pages.Customers.Instances.title')}</Page.Title>
              <Page.Subtitle>
                {t('Pages.Customers.Instances.subtitle')}
              </Page.Subtitle>
            </Page.Heading>
          </Page.Leading>
          <Page.Actions>
            <Button
              variant="outline"
              nativeButton={false}
              role="link"
              render={
                <Link
                  to="/settings/metadata"
                  search={{ resourceType: 'INSTANCE' }}
                >
                  <DatabaseZap className="size-4" />
                  {t(
                    'Pages.Settings.Metadata.configureFieldsButton',
                    'Configure metadata fields',
                  )}
                </Link>
              }
            />
          </Page.Actions>
        </Page.Header>
        <RouteTabs tabs={tabs} />
        <FilterTableLayout.Controls>
          <SignalCounts
            active={activeSignal}
            instances={instances}
            onChange={(signal) => onSearchChange?.({ signal })}
            signals={signals}
          />
        </FilterTableLayout.Controls>
        <div className="flex-1 min-h-0">
          <InstancesTable
            activeSignal={activeSignal}
            billing={billing}
            instances={instances}
            period={
              signals.standing.canChoosePeriod ? (
                <StandingPeriodControl
                  isPending={signals.standing.isRefreshing}
                  onChange={(range) => onSearchChange?.({ range })}
                  value={search.range}
                  window={signals.standing.window}
                />
              ) : undefined
            }
            signals={signals}
          />
        </div>
      </Page>

      {/* Dialog overlay */}
      {children}
    </>
  );
}
