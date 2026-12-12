import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { useDistanceText } from '../hooks/use-distance-text';
import { formatUtcDay } from '../logic/format';
import type { InstanceTerm } from '../logic/term';
import { EmptyCell } from './empty-cell';

const DISTANCE_TONE = {
  expired: 'bg-destructive-subtle text-destructive-subtle-foreground',
  soon: 'bg-warning-subtle text-warning-subtle-foreground',
} as const;

/** The end of the license term, and how far it is: "in 12 days", "expired 6 days ago". */
export function TermEndCell({ term }: { term: InstanceTerm }) {
  const { t } = useTranslation();
  const distance = useDistanceText();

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
