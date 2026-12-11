import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Skeleton } from '@/components/ui/skeleton';
import { StandingBadge } from '@/domains/instance-standing';
import {
  formatUtcDay,
  type InstanceSignalRow,
  type InstanceSignals,
  useDistanceFrom,
  useDistanceText,
} from '@/domains/instance-signals';
import { cn } from '@/lib/utils';
import { HeadlineMeter } from './headline-meter';
import { LastActivityText } from './last-activity-text';

/** A cell with nothing to say: a dash for the eye, and its words for a screen reader. */
function EmptyCell({ label }: { label?: string }) {
  return (
    <span className="text-muted-foreground">
      <span aria-hidden="true">—</span>
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  );
}

const PENDING = (
  <Skeleton
    aria-busy="true"
    className="h-5 w-16"
    data-testid="signal-cell-pending"
  />
);

const DISTANCE_TONE = {
  expired: 'bg-destructive-subtle text-destructive-subtle-foreground',
  soon: 'bg-warning-subtle text-warning-subtle-foreground',
} as const;

/** The end of the license term, and how far it is: "in 12 days", "expired 6 days ago". */
export function TermEndCell({ row }: { row: InstanceSignalRow }) {
  const { t } = useTranslation();
  const distance = useDistanceText();
  const { term } = row;

  if (term.kind === 'open') {
    return <EmptyCell label={t('Features.InstanceSignals.term.open')} />;
  }
  const tone =
    term.kind === 'expired'
      ? DISTANCE_TONE.expired
      : term.soon
        ? DISTANCE_TONE.soon
        : undefined;

  return (
    <div className="flex flex-col items-start" data-term={term.kind}>
      <span className="whitespace-nowrap tabular-nums">
        {formatUtcDay(term.endsAt)}
      </span>
      <span
        className={cn(
          'text-xs text-muted-foreground',
          tone && cn('rounded-sm px-1 font-medium', tone),
        )}
      >
        {distance(term.days, term.kind === 'expired')}
      </span>
    </div>
  );
}

/** The end of a trial that is running, with its distance; a dash for a subscription that is not on trial. */
export function TrialEndCell({
  row,
  signals,
}: {
  row: InstanceSignalRow;
  signals: InstanceSignals;
}) {
  const distanceFrom = useDistanceFrom(signals.now);
  if (signals.billing.isPending) {
    return PENDING;
  }
  if (!row.trial?.endsAt) {
    return <EmptyCell />;
  }

  return (
    <div className="flex flex-col items-start">
      <span className="whitespace-nowrap tabular-nums">
        {formatUtcDay(row.trial.endsAt)}
      </span>
      <span className="text-xs text-muted-foreground">
        {distanceFrom(row.trial.endsAt)}
      </span>
    </div>
  );
}

/** The next date the subscription bills or stops on, or since when it is unpaid. */
export function NextDueCell({
  row,
  signals,
}: {
  row: InstanceSignalRow;
  signals: InstanceSignals;
}) {
  const { t } = useTranslation();
  const { nextDue } = row;
  if (signals.billing.isPending) {
    return PENDING;
  }
  if (!nextDue) {
    return <EmptyCell />;
  }
  if (nextDue.kind === 'pastDue') {
    return (
      <span className="inline-flex items-start gap-1 rounded-sm bg-destructive-subtle px-1.5 py-0.5 text-xs font-medium text-destructive-subtle-foreground">
        <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
        {nextDue.since
          ? t('Features.InstanceSignals.nextDue.pastDue', {
              date: formatUtcDay(nextDue.since),
            })
          : t('Features.InstanceSignals.nextDue.pastDueUndated')}
      </span>
    );
  }

  return (
    <div className="flex flex-col items-start">
      <span className="whitespace-nowrap tabular-nums">
        {formatUtcDay(nextDue.at)}
      </span>
      <span className="text-xs text-muted-foreground">
        {t(`Features.InstanceSignals.nextDue.${nextDue.kind}`)}
      </span>
    </div>
  );
}

/** The standing badge with the meter that decides it; empty for an instance the summary does not list yet. */
export function StandingCell({
  row,
  signals,
}: {
  row: InstanceSignalRow;
  signals: InstanceSignals;
}) {
  if (signals.standing.isPending) {
    return PENDING;
  }
  if (!row.standing) {
    return null;
  }

  return (
    <div className="flex min-w-36 flex-col items-start gap-1.5">
      <StandingBadge standing={row.standing.standing} />
      <HeadlineMeter meter={row.standing.headline} />
    </div>
  );
}

/** The last report or read inside the window, or what the window leaves unsaid, never "never". */
export function LastActivityCell({
  row,
  signals,
}: {
  row: InstanceSignalRow;
  signals: InstanceSignals;
}) {
  const { window } = signals.standing;
  if (signals.standing.isPending) {
    return PENDING;
  }
  if (!row.standing || !window) {
    return null;
  }

  return <LastActivityText reading={row.standing} window={window} />;
}
