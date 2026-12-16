import { useQueries } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { BillingHealth, InvoiceSummary } from '@/api-client';
import { listInvoicesOptions } from '@/api-client/@tanstack/react-query.gen';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  formatUtcDate,
  InvoiceStatusBadge,
  RetryableProblem,
} from '@/domains/billing';
import { MAX_PAGE_SIZE } from '@/lib/api/pagination';
import { formatMoney } from '@/lib/money';
import { byLongestWait, waitingSince } from '../logic/invoices-to-handle';
import { CardLoading } from './card-loading';

const ROWS = 5;

type InvoicesQuery = NonNullable<
  Parameters<typeof listInvoicesOptions>[0]
>['query'];

// The API narrows a list by every filter it is given at once, so each reason an
// invoice waits is a read of its own, sent only when the health counts some.
// ponytail: one page of each; past 200 of one kind the oldest may be on the next.
const readOf = (count: number, query: InvoicesQuery) => ({
  count,
  options: {
    ...listInvoicesOptions({ query: { ...query, limit: MAX_PAGE_SIZE } }),
    enabled: count > 0,
    retry: false,
    retryOnMount: false,
  },
});

/**
 * The invoices the health of billing counts as overdue, held or refused by the
 * payment provider, by name, the one that has waited longest first. The counts are
 * the health's, so that the card and the lines above it never disagree.
 */
export function InvoicesToHandleCard({
  health,
  locale,
}: {
  health: BillingHealth;
  locale: string;
}) {
  const { t } = useTranslation();
  const kinds = [
    readOf(health.overdueInvoices, { overdue: true }),
    readOf(health.heldInvoices.count, { held: true }),
    readOf(health.pushFailures.count, { status: ['PUSH_FAILED'] }),
  ];
  const reads = useQueries({ queries: kinds.map(({ options }) => options) });
  const failed = reads.find((read) => read.isError);
  // A push that failed once is tried again by itself: the health counts the ones
  // that keep failing, which are the oldest of the list.
  const invoices = reads
    .flatMap((read, index) =>
      [...(read.data?.items ?? [])]
        .sort(byLongestWait)
        .slice(0, kinds[index].count),
    )
    .sort(byLongestWait)
    .slice(0, ROWS);
  const total = kinds.reduce((sum, { count }) => sum + count, 0);
  const more = total - invoices.length;

  function retry() {
    reads.forEach((read) => {
      if (read.isError) {
        void read.refetch();
      }
    });
  }

  function renderInvoice(invoice: InvoiceSummary) {
    const { at, kind } = waitingSince(invoice);
    const since = t(`Pages.Dashboard.invoicesToHandle.${kind}`, {
      date: formatUtcDate(at, locale),
    });

    return (
      <li
        key={invoice.id}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto_7.5rem]"
      >
        <div className="min-w-0">
          {/* A customer may have several: the name of the link tells them apart. */}
          <Link
            to="/invoices/$invoiceId"
            params={{ invoiceId: invoice.id }}
            aria-label={`${invoice.customerName}, ${invoice.instanceName}, ${since}`}
            className="font-medium hover:underline"
          >
            {invoice.customerName}
          </Link>
          <p className="text-xs text-muted-foreground sm:truncate">
            {invoice.instanceName}
            {' · '}
            {since}
          </p>
        </div>
        <InvoiceStatusBadge invoice={invoice} />
        <span className="font-medium tabular-nums sm:text-right">
          {formatMoney(invoice.currency, invoice.total, locale)}
        </span>
      </li>
    );
  }

  function renderBody() {
    if (failed) {
      return <RetryableProblem error={failed.error} onRetry={retry} />;
    }
    if (reads.some((read) => read.isLoading)) {
      return <CardLoading />;
    }
    if (total === 0) {
      return (
        <p className="text-sm text-muted-foreground">
          {t('Pages.Dashboard.invoicesToHandle.empty')}
        </p>
      );
    }
    return (
      <>
        <ul className="divide-y divide-border">
          {invoices.map(renderInvoice)}
        </ul>
        {more > 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            {t('Pages.Dashboard.invoicesToHandle.more', { count: more })}
          </p>
        ) : null}
      </>
    );
  }

  return (
    <Card data-testid="dashboard-invoices-to-handle">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <CardTitle>{t('Pages.Dashboard.invoicesToHandle.title')}</CardTitle>
          <CardDescription>
            {t('Pages.Dashboard.invoicesToHandle.description')}
          </CardDescription>
        </div>
        <Link
          to="/invoices"
          className="inline-flex shrink-0 items-center gap-1 text-sm font-medium whitespace-nowrap text-primary-subtle-foreground"
        >
          {t('Pages.Dashboard.billing.viewAll')}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </CardHeader>
      <CardContent>{renderBody()}</CardContent>
    </Card>
  );
}
