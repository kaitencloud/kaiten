import { CalendarRange } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { FeatureTarget } from '@/api-client';
import { cn } from '@/lib/utils';
import { useFeaturePeriodFormatter } from '../hooks';
import { FeatureStageBadge } from './feature-stage-badge';

type FeatureTargetLabelProps = {
  className?: string;
  /** The stage a Feature aims at and the period it aims at it for; none when nothing is promised. */
  target: FeatureTarget | null | undefined;
};

/**
 * What a Feature is aimed at: the stage, as its badge, and the period, written in the
 * reader's language. A Feature with no target says so in muted text, and no stage or date
 * is invented for it. The label draws what was set and computes nothing from today's date:
 * it does not read a target as late or reached.
 */
export function FeatureTargetLabel({
  className,
  target,
}: FeatureTargetLabelProps) {
  const { t } = useTranslation();
  const formatPeriod = useFeaturePeriodFormatter();

  if (!target) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 text-sm text-muted-foreground',
          className,
        )}
      >
        <CalendarRange aria-hidden className="size-3.5 shrink-0" />
        {t('Features.FeatureCatalog.target.none')}
      </span>
    );
  }

  return (
    <div
      className={cn(
        'inline-flex flex-wrap items-center gap-x-2 gap-y-1',
        className,
      )}
      data-target-period={target.period}
      data-target-stage={target.stage}
    >
      <FeatureStageBadge stage={target.stage} />
      <span className="inline-flex items-center gap-1 text-sm whitespace-nowrap">
        <CalendarRange
          aria-hidden
          className="size-3.5 shrink-0 text-muted-foreground"
        />
        {formatPeriod(target.period)}
      </span>
    </div>
  );
}
