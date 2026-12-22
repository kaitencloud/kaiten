import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Gauge } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  billingHealthQueryOptions,
  useBillingCapabilities,
  useBillingScreenOffered,
  useCanPerform,
} from '@/domains/billing';
import {
  dashboardSummaryQueryOptions,
  readInstanceStandings,
} from '@/domains/instance-standing';
import { StandingPeriodControl } from '@/domains/instance-signals';
import { Page } from '@/functionals/page';
import { RouteTabs } from '@/functionals/route-tabs';
import { getAppLocale } from '@/lib/app-locale';
import { formatTimeOfDay } from '@/lib/feed-time';
import { activityWindows, retentionCutLines } from '../logic/activity';
import {
  type AttentionLine,
  buildBillingAttention,
  buildCustomersAttention,
  buildIntegrationAttention,
  buildOfferAttention,
  customersQuietChecks,
} from '../logic/attention';
import {
  type DashboardRange,
  type DashboardView,
  toDashboardSearch,
} from '../search';
import { BillingView } from './billing-view';
import { CustomersView } from './customers-view';
import { IntegrationView } from './integration-view';
import { OfferView } from './offer-view';

type DashboardPageProps = {
  view: DashboardView;
  range: DashboardRange;
  onRangeChange: (range: DashboardRange) => void;
};

const countOf = (lines: AttentionLine[]) =>
  lines.reduce((sum, line) => sum + line.count, 0) || undefined;

/**
 * The console's home: one view per reader. Customers speaks to the people who sell
 * and support, Offer to the people who decide what is sold and who it is opened to,
 * Integration to the people who wired Kaiten in, Billing, where it is on, to the
 * people who follow the invoices. The lines that need attention are
 * built here, once, so that the count of a tab is the total of its card. The
 * route's loader has the summary ready; this reads it with Suspense.
 */
export function DashboardPage({
  view,
  range,
  onRangeChange,
}: DashboardPageProps) {
  const { t } = useTranslation();
  const locale = getAppLocale();
  const { data: summary } = useSuspenseQuery(
    dashboardSummaryQueryOptions(range),
  );
  const standingWindow = readInstanceStandings(summary).window;
  const checkedAt = formatTimeOfDay(summary.asOf, locale);
  const cutLines = retentionCutLines(t, activityWindows(summary));
  const billingOffered = useBillingScreenOffered({ action: 'health.read' });
  const health = useQuery({
    ...billingHealthQueryOptions,
    enabled: billingOffered,
  });
  // A payment provider whose connection was lost is told on Billing, with the way
  // to its connector for a session that may open it.
  const { capabilities } = useBillingCapabilities();
  const mayOpenConnector = useCanPerform('connector.settings.read');
  const lines = {
    billing: health.data
      ? buildBillingAttention(health.data, t, locale, {
          mayOpenConnector,
          providers: capabilities?.providers,
        })
      : [],
    customers: buildCustomersAttention(summary, t, locale, health.data),
    integration: buildIntegrationAttention(summary, t, locale),
    offer: buildOfferAttention(summary, t, locale),
  } satisfies Record<DashboardView, AttentionLine[]>;

  function renderView() {
    switch (view) {
      case 'billing':
        return (
          <BillingView
            summary={summary}
            locale={locale}
            health={health}
            lines={lines.billing}
          />
        );
      case 'offer':
        return (
          <OfferView
            summary={summary}
            locale={locale}
            checkedAt={checkedAt}
            lines={lines.offer}
          />
        );
      case 'integration':
        return (
          <IntegrationView
            summary={summary}
            locale={locale}
            checkedAt={checkedAt}
            lines={lines.integration}
          />
        );
      case 'customers':
        return (
          <CustomersView
            summary={summary}
            locale={locale}
            checkedAt={checkedAt}
            lines={lines.customers}
            billingOffered={billingOffered}
            checked={customersQuietChecks(summary, t, health.data)}
          />
        );
    }
  }

  return (
    <Page layout="scroll">
      <Page.Fixed className="pb-2">
        <Page.Header>
          <Page.Leading>
            <Page.Icon>
              <Gauge
                className="size-8 text-primary-subtle-foreground"
                aria-hidden
              />
            </Page.Icon>
            <Page.Heading>
              <Page.Title>{t('Pages.Dashboard.title')}</Page.Title>
              <Page.Subtitle>{t('Pages.Dashboard.subtitle')}</Page.Subtitle>
            </Page.Heading>
          </Page.Leading>
          <Page.Actions className="flex flex-wrap items-center gap-3">
            {/* The same control as the lists that read the standing, with the window this summary
                was computed over as the tooltip of the period in use. Nothing on Billing is
                counted over a period. */}
            {view === 'billing' ? null : (
              <StandingPeriodControl
                label={t('Pages.Dashboard.range.label')}
                onChange={onRangeChange}
                value={range}
                window={standingWindow}
              />
            )}
            <span className="text-sm text-muted-foreground">
              {t('Pages.Dashboard.range.asOf', { time: checkedAt })}
            </span>
          </Page.Actions>
        </Page.Header>
        <RouteTabs
          className="mt-4"
          // Four tabs and their counts are wider than a phone.
          listClassName="no-scrollbar max-w-full overflow-x-auto"
          tabs={[
            {
              id: 'customers',
              label: t('Pages.Dashboard.tabs.customers'),
              to: '/dashboard',
              search: toDashboardSearch({ range, view: 'customers' }),
              count: countOf(lines.customers),
            },
            {
              id: 'offer',
              label: t('Pages.Dashboard.tabs.offer'),
              to: '/dashboard',
              search: toDashboardSearch({ range, view: 'offer' }),
              count: countOf(lines.offer),
            },
            {
              id: 'integration',
              label: t('Pages.Dashboard.tabs.integration'),
              to: '/dashboard',
              search: toDashboardSearch({ range, view: 'integration' }),
              count: countOf(lines.integration),
            },
            ...(billingOffered
              ? [
                  {
                    id: 'billing',
                    label: t('Pages.Dashboard.tabs.billing'),
                    to: '/dashboard',
                    search: toDashboardSearch({ range, view: 'billing' }),
                    count: countOf(lines.billing),
                  },
                ]
              : []),
          ]}
        />
        {cutLines.length === 0 || view === 'billing' ? null : (
          <div
            data-testid="dashboard-activity-cut"
            className="mt-3 space-y-1 text-sm text-muted-foreground"
          >
            {cutLines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
      </Page.Fixed>
      {/* The scroll area lets its content grow to its natural width: contained, the
          cards keep to the screen and a wide table scrolls inside its own. */}
      <Page.Scroll contentClassName="pt-2 contain-inline-size">
        {renderView()}
      </Page.Scroll>
    </Page>
  );
}
