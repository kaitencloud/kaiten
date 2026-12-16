import { useQueries } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { InvoiceSummary } from '@/api-client';
import { listInvoicesOptions } from '@/api-client/@tanstack/react-query.gen';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  formatUtcDate,
  InvoiceStatusBadge,
  RetryableProblem,
} from '@/domains/billing';
import { MAX_PAGE_SIZE } from '@/lib/api/pagination';
import { formatMoney } from '@/lib/money';
import { invoicesToHandle, waitingSince } from '../logic/invoices-to-handle';

const ROWS = 5;

// The API narrows a list by every filter it is given at once, so each reason an
// invoice waits for a hand is a read of its own.
// ponytail: one page of each; past 200 of one kind the oldest may be on the next.
const READS = [
  { overdue: true },
  { held: true },
  { status: ['PUSH_FAILED', 'PAYMENT_FAILED'] },
] satisfies NonNullable<Parameters<typeof listInvoicesOptions>[0]>['query'][];

const readOptions = READS.map((query) => ({
  ...listInvoicesOptions({ query: { ...query, limit: MAX_PAGE_SIZE } }),
  retry: false,
  retryOnMount: false,
}));

/** The invoices someone has to act on, the one that has waited longest first. */
export function InvoicesToHandleCard({ locale }: { locale: string }) {
  const { t } = useTranslation();
  const reads = useQueries({ queries: readOptions });
  const failed = reads.find((read) => read.isError);
  const invoices = invoicesToHandle(
    reads.flatMap((read) => read.data?.items ?? []),
  );
  const more = invoices.length - ROWS;

  function retry() {
    reads.forEach((read) => {
      if (read.isError) {
        void read.refetch();
      }
    });
  }

  function renderInvoice(invoice: InvoiceSummary) {
    return (
      <li
        key={invoice.id}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto_7.5rem]"
      >
        <div className="min-w-0">
          <Link
            to="/invoices/$invoiceId"
            params={{ invoiceId: invoice.id }}
            className="font-medium hover:underline"
          >
            {invoice.customerName}
          </Link>
          <p className="text-xs text-muted-foreground sm:truncate">
            {invoice.instanceName}
            {' · '}
            {t(
              invoice.dueAt
                ? 'Pages.Dashboard.invoicesToHandle.due'
                : 'Pages.Dashboard.invoicesToHandle.composed',
              { date: formatUtcDate(waitingSince(invoice), locale) },
            )}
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
    if (reads.some((read) => read.isPending)) {
      return (
        <div className="space-y-2" aria-busy>
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-11/12" />
        </div>
      );
    }
    if (invoices.length === 0) {
      return (
        <p className="text-sm text-muted-foreground">
          {t('Pages.Dashboard.invoicesToHandle.empty')}
        </p>
      );
    }
    return (
      <ul className="divide-y divide-border">
        {invoices.slice(0, ROWS).map(renderInvoice)}
      </ul>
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
          className="inline-flex items-center gap-1 text-sm font-medium text-primary-subtle-foreground"
        >
          {t('Pages.Dashboard.billing.viewAll')}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </CardHeader>
      <CardContent>
        {renderBody()}
        {!failed && more > 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            {t('Pages.Dashboard.invoicesToHandle.more', { count: more })}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
