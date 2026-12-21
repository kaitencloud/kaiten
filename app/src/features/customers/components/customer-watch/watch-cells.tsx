import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { InstanceStatusBadge } from '@/domains/customer-management';
import {
  EmptyCell,
  formatUtcMoment,
  HeadlineMeter,
  type InstanceSignals,
  LastActivityText,
  NoActivityInWindow,
  TermEndCell,
} from '@/domains/instance-signals';
import { StandingBadge } from '@/domains/instance-standing';
import { DataTableRowExpander, type Row } from '@/functionals/table';
import { cn } from '@/lib/utils';
import { getCustomerDetailTarget } from '../../utils/customer-path';
import type { CustomerEntry, WatchEntry } from './watch-entries';

const PENDING = (
  <Skeleton
    aria-busy="true"
    className="h-5 w-16"
    data-testid="watch-cell-pending"
  />
);

const LEVEL_CLASS = {
  act: 'border-transparent bg-destructive-subtle text-destructive-subtle-foreground',
  calm: 'text-muted-foreground',
  look: 'border-transparent bg-warning-subtle text-warning-subtle-foreground',
} as const;

/** The name of a customer, which leads to its page, with how many instances it has and the toggle that lists them. */
export function CustomerNameCell({ row }: { row: Row<WatchEntry> }) {
  const { t } = useTranslation();
  const entry = row.original;

  if (entry.kind === 'instance') {
    return (
      <div className="flex min-w-0 flex-col ps-12">
        <Link
          className="w-fit font-medium hover:underline"
          params={{ instanceSlug: entry.instance.slug }}
          to="/customers/instances/$instanceSlug"
        >
          {entry.instance.name}
        </Link>
        <span className="text-xs text-muted-foreground">
          {entry.instance.license.name}
        </span>
      </div>
    );
  }
  const { customer, instances } = entry.watch;

  return (
    <div className="flex min-w-0 items-start gap-1">
      <DataTableRowExpander
        label={t('Pages.Customers.Watch.instancesOf', { name: customer.name })}
        row={row}
      />
      <div className="flex min-w-0 flex-col">
        <Link
          className="w-fit font-medium hover:underline"
          {...getCustomerDetailTarget(customer.slug)}
        >
          {customer.name}
        </Link>
        <span className="text-xs text-muted-foreground">
          {t('Pages.Customers.Watch.instances', { count: instances.length })}
        </span>
      </div>
    </div>
  );
}

/** The level of a customer as a badge with its word; an instance has none of its own. */
export function LevelCell({
  complete,
  entry,
}: {
  complete: boolean;
  entry: WatchEntry;
}) {
  const { t } = useTranslation();
  if (entry.kind === 'instance') {
    return null;
  }
  const { level } = entry.watch;
  const word = level === 'calm' && !complete ? 'unknown' : level;

  return (
    <Badge
      className={cn('whitespace-nowrap font-medium', LEVEL_CLASS[level])}
      data-level={level}
      variant="outline"
    >
      {t(`Pages.Customers.Watch.level.${word}`)}
    </Badge>
  );
}

export function StatusCell({ entry }: { entry: WatchEntry }) {
  return (
    <InstanceStatusBadge
      status={
        entry.kind === 'customer'
          ? entry.watch.worstStatus
          : (entry.instance.status ?? undefined)
      }
    />
  );
}

const named = (name: string) => (
  <span className="text-xs text-muted-foreground">{name}</span>
);

/** The worst standing of a customer with the instance it is of, or an instance's own with its meter. */
export function StandingCell({
  entry,
  signals,
}: {
  entry: WatchEntry;
  signals: InstanceSignals;
}) {
  if (signals.standing.isPending) {
    return PENDING;
  }
  const found =
    entry.kind === 'customer'
      ? entry.watch.worstStanding
      : entry.row.standing
        ? { instance: entry.instance, reading: entry.row.standing }
        : null;
  if (!found) {
    return null;
  }

  return (
    <div className="flex min-w-36 flex-col items-start gap-0.5">
      <StandingBadge standing={found.reading.standing} />
      {entry.kind === 'customer' ? named(found.instance.name) : null}
      <HeadlineMeter meter={found.reading.headline} />
    </div>
  );
}

/** The nearest, or most overdue, term end of a customer, with its instance; an instance's own. */
export function TermCell({ entry }: { entry: WatchEntry }) {
  if (entry.kind === 'instance') {
    return <TermEndCell term={entry.row.term} />;
  }
  const { nearestTerm } = entry.watch;
  if (!nearestTerm) {
    return <EmptyCell />;
  }

  return (
    <div className="flex flex-col items-start gap-0.5">
      <TermEndCell term={nearestTerm.term} />
      {named(nearestTerm.instance.name)}
    </div>
  );
}

/**
 * The last activity of a customer inside the window, with the instance it is of;
 * what the window leaves unsaid when its instances did nothing there, which is not
 * "never"; and nothing when none of its instances has a standing to say it.
 */
export function ActivityCell({
  entry,
  signals,
}: {
  entry: WatchEntry;
  signals: InstanceSignals;
}) {
  const { window } = signals.standing;
  if (signals.standing.isPending) {
    return PENDING;
  }
  if (!window) {
    return null;
  }
  if (entry.kind === 'instance') {
    return entry.row.standing ? (
      <LastActivityText reading={entry.row.standing} window={window} />
    ) : null;
  }
  const { hasStanding, lastActivity } = entry.watch;
  if (lastActivity) {
    return (
      <div className="flex flex-col items-start gap-0.5">
        <span className="whitespace-nowrap text-sm tabular-nums">
          {formatUtcMoment(lastActivity.at)}
        </span>
        {named(lastActivity.instance.name)}
      </div>
    );
  }

  return hasStanding ? <NoActivityInWindow window={window} /> : null;
}

export type { CustomerEntry };
