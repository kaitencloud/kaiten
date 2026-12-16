import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  type GlobalAuditEntry,
  globalAuditTrailQueryOptions,
  resolveEventLabel,
} from '@/domains/audit-trail';
import { formatRelativeTimeToNow } from '@/lib/feed-time';
import type { DashboardView } from '../search';

const ROWS = 6;
// One feed for every view: a night of renewals is hundreds of invoice events, and
// must not empty the others.
const FEED_LIMIT = 300;

// What is sold and to whom it is opened. An add-on or a voucher held by an instance is
// the customer's (`INSTANCE_VOUCHER_REDEEMED`), not the catalogue's.
const OFFER = /^(ADDON|ENTITLEMENT|FEATURE_FLAG|LICENSE|VOUCHER)_/;
const CUSTOMER =
  /^CUSTOMER_|^INSTANCE_(ADDON|ENTITLEMENT_EXCEPTION|VOUCHER)_|BILLING|PAYMENT|CHECKOUT/;
const MONEY = /BILLING|INVOICE|PAYMENT|CHECKOUT/;

// The views an event is news on. A subscription is news for the people who follow the
// customer as well as the money, and a flag for the people who read it in their code;
// an invoice is on Billing alone. Integration takes what no other view claims.
const BELONGS: Record<DashboardView, (eventName: string) => boolean> = {
  billing: (eventName) => MONEY.test(eventName),
  customers: (eventName) =>
    CUSTOMER.test(eventName) && !eventName.includes('INVOICE'),
  integration: (eventName) =>
    eventName.startsWith('FEATURE_FLAG_') ||
    ![OFFER, CUSTOMER, MONEY].some((group) => group.test(eventName)),
  offer: (eventName) => OFFER.test(eventName),
};

export function selectRecentChanges(
  entries: GlobalAuditEntry[],
  view: DashboardView,
): GlobalAuditEntry[] {
  return entries
    .filter((entry) => BELONGS[view](entry.eventName))
    .slice(0, ROWS);
}

type RecentChangesCardProps = {
  view: DashboardView;
  locale: string;
};

/**
 * The last changes of the audit trail that belong to the view, read without
 * suspending: the page draws with or without them.
 */
export function RecentChangesCard({ view, locale }: RecentChangesCardProps) {
  const { t } = useTranslation();
  const feed = useQuery(globalAuditTrailQueryOptions(FEED_LIMIT, true));
  const entries = feed.data ? selectRecentChanges(feed.data, view) : [];

  return (
    <Card data-testid="dashboard-recent-changes">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <CardTitle>{t('Pages.Dashboard.changes.title')}</CardTitle>
          <CardDescription>
            {t(`Pages.Dashboard.changes.${view}Description`)}
          </CardDescription>
        </div>
        <Link
          to="/audit-trail"
          className="inline-flex items-center gap-1 text-sm font-medium text-primary-subtle-foreground"
        >
          {t('Pages.Dashboard.changes.viewAll')}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </CardHeader>
      <CardContent>
        {feed.isPending ? (
          <div className="space-y-2" aria-busy>
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-11/12" />
            <Skeleton className="h-5 w-10/12" />
          </div>
        ) : feed.isError ? (
          <p className="text-sm text-muted-foreground">
            {t('Pages.Dashboard.changes.unavailable')}
          </p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('Pages.Dashboard.changes.empty')}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1 py-2 sm:grid-cols-[8rem_10rem_minmax(0,1fr)] text-sm first:pt-0 last:pb-0"
              >
                <span className="tabular-nums text-muted-foreground">
                  {formatRelativeTimeToNow(entry.timestamp, locale)}
                </span>
                <span className="truncate font-medium">
                  {entry.actor?.name ?? t('Pages.Dashboard.changes.system')}
                </span>
                <span className="col-span-2 min-w-0 truncate sm:col-span-1">
                  <span className="mr-2 font-mono text-xs text-muted-foreground">
                    {resolveEventLabel(entry.eventName, t)}
                  </span>
                  {[entry.customerName, entry.instanceName]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
