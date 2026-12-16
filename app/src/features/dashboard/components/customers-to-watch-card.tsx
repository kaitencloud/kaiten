import { Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  RetryableProblem,
  useBillingCapabilities,
  useInstancesBilling,
} from '@/domains/billing';
import { useInstancesWithRelations } from '@/domains/customer-management';
import {
  SignalBadges,
  useInstanceSignals,
  watchCustomers,
} from '@/domains/instance-signals';
import type { DashboardRange } from '../search';
import { CardLoading } from './card-loading';

const ROWS = 5;

/**
 * The first of the customers to watch, with the signals that put them there: the same
 * order, from the same reads, as the "To watch" view of the Customers page, which the
 * card opens. It reads every instance and every subscription, so it draws on its own
 * and the page never waits for it; it shows nothing until each read is in, as a missing
 * one would change the order.
 */
export function CustomersToWatchCard({ range }: { range: DashboardRange }) {
  const { t } = useTranslation();
  const instances = useInstancesWithRelations();
  const billing = useInstancesBilling();
  const capabilities = useBillingCapabilities();
  const signals = useInstanceSignals({ billing, range });
  const items = instances.data?.instances.items;
  const watch = useMemo(
    () => watchCustomers(items ?? [], signals.rowOf, signals.reads),
    [items, signals],
  );
  const rows = watch.rows.filter((row) => row.level !== 'calm');
  const more = rows.length - ROWS;

  function renderCustomer({
    customer,
    level,
    signals: raised,
  }: (typeof rows)[number]) {
    return (
      <li
        key={customer.slug}
        className="space-y-1.5 py-2.5 first:pt-0 last:pb-0"
      >
        <div className="flex items-baseline justify-between gap-3">
          <Link
            to="/customers/$customerSlug"
            params={{ customerSlug: customer.slug }}
            className="font-medium hover:underline"
          >
            {customer.name}
          </Link>
          <span className="shrink-0 text-xs text-muted-foreground">
            {t(`Pages.Customers.Watch.level.${level}`)}
          </span>
        </div>
        <SignalBadges complete kinds={raised.map(({ kind }) => kind)} />
      </li>
    );
  }

  function renderBody() {
    if (instances.isError && !items) {
      return (
        <RetryableProblem
          error={instances.error}
          onRetry={() => void instances.refetch()}
        />
      );
    }
    if (
      !items ||
      capabilities.isPending ||
      billing.isPending ||
      signals.standing.isPending
    ) {
      return <CardLoading />;
    }
    if (rows.length === 0) {
      return (
        <p className="text-sm text-muted-foreground">
          {/* Without a read, as where billing is off, the view it opens says no more. */}
          {t(
            watch.complete
              ? 'Pages.Dashboard.toWatch.empty'
              : 'Pages.Dashboard.toWatch.unknown',
          )}
        </p>
      );
    }
    return (
      <>
        <ul className="divide-y divide-border">
          {rows.slice(0, ROWS).map(renderCustomer)}
        </ul>
        {more > 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            <Link
              to="/customers"
              search={{ range, view: 'watch' }}
              className="hover:underline"
            >
              {t('Pages.Dashboard.toWatch.more', { count: more })}
            </Link>
          </p>
        ) : null}
      </>
    );
  }

  return (
    <Card data-testid="dashboard-to-watch">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <CardTitle>{t('Pages.Dashboard.toWatch.title')}</CardTitle>
          <CardDescription>
            {t('Pages.Dashboard.toWatch.description')}
          </CardDescription>
        </div>
        <Link
          to="/customers"
          search={{ range, view: 'watch' }}
          className="inline-flex shrink-0 items-center gap-1 text-sm font-medium whitespace-nowrap text-primary-subtle-foreground"
        >
          {t('Pages.Dashboard.toWatch.viewAll')}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </CardHeader>
      <CardContent>
        {renderBody()}
        {billing.failed ? (
          <p className="mt-3 text-sm text-muted-foreground">
            {t('Pages.Dashboard.trials.unavailable')}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
