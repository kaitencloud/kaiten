import { useTranslation } from 'react-i18next';
import { formatDate } from '@/lib/format-date';
import { axisPosition, type CalendarAxis } from './calendar-axis';

export function CalendarTrack({
  axis,
  now,
  header = false,
}: {
  axis: CalendarAxis;
  now: Date;
  header?: boolean;
}) {
  const { t } = useTranslation();
  function renderTick(tick: number) {
    return (
      <span
        aria-hidden
        key={tick}
        className="absolute inset-y-0 border-l border-border/60"
        style={{ left: axisPosition(axis, tick) + '%' }}
      >
        {header ? (
          <span className="absolute top-1 left-1 whitespace-nowrap text-xs text-muted-foreground">
            {formatDate(tick, {
              month: 'short',
              ...(axis.weekly
                ? { day: 'numeric' as const }
                : { year: 'numeric' as const }),
              timeZone: 'UTC',
            })}
          </span>
        ) : null}
      </span>
    );
  }
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {axis.ticks.map(renderTick)}
      <span
        className="absolute inset-y-0 border-l-2 border-primary"
        style={{ left: axisPosition(axis, now.getTime()) + '%' }}
      >
        {header ? (
          <span className="absolute bottom-1 -translate-x-1/2 rounded bg-primary px-1 text-xs text-primary-foreground">
            {t('Pages.FeatureFlags.Calendar.today')}
          </span>
        ) : null}
      </span>
    </div>
  );
}
