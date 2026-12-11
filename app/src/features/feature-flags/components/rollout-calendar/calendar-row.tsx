import { CalendarFlagLink } from './calendar-flag-link';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { axisPosition, type CalendarAxis } from './calendar-axis';
import { STATE_ICONS } from './calendar-counts';
import type { CalendarRow } from './calendar-model';
import { rolloutDetails, sourceName, standingText } from './calendar-text';
import { CalendarTrack } from './calendar-track';

export function RolloutCalendarRow({
  row,
  axis,
  now,
}: {
  row: CalendarRow;
  axis: CalendarAxis;
  now: Date;
}) {
  const { t } = useTranslation();
  const id = useId();
  const Icon = STATE_ICONS[row.state];
  const name = sourceName(row, t);
  const details = rolloutDetails(row, t);
  const from = axisPosition(axis, Date.parse(row.rollout.start.date));
  const to = axisPosition(axis, Date.parse(row.rollout.end.date));
  const label = t('Pages.FeatureFlags.Calendar.bar', {
    flag: row.flag.name,
    rule: name,
    state: t(`Pages.FeatureFlags.Calendar.states.${row.state}`),
  });
  function renderDetail(detail: string) {
    return <p key={detail}>{detail}</p>;
  }
  return (
    <tr
      className={cn(
        'border-t align-top',
        row.disabled && 'text-muted-foreground',
      )}
      data-testid="rollout-calendar-row"
      data-state={row.state}
    >
      <th scope="row" className="p-4 text-left font-normal">
        <CalendarFlagLink flag={row.flag} />
        <p className="mt-1 text-xs text-muted-foreground">{name}</p>
      </th>
      <td className="p-4">
        <span className="inline-flex items-center gap-1.5 text-sm font-medium">
          <Icon aria-hidden className="size-4" />
          {t(`Pages.FeatureFlags.Calendar.states.${row.state}`)}
        </span>
        <p className="mt-1 text-xs text-muted-foreground">
          {standingText(row, t)}
        </p>
      </td>
      <td className="relative px-3 py-6">
        <CalendarTrack axis={axis} now={now} />
        <span className="sr-only" id={id}>
          {details.join(' ')}
        </span>
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={label}
                aria-describedby={id}
                data-testid="rollout-calendar-bar"
                className={cn(
                  'absolute top-6 h-7 min-w-2 rounded border-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  row.disabled
                    ? 'border-dashed border-muted-foreground bg-muted'
                    : row.state === 'running'
                      ? 'border-primary bg-primary-subtle'
                      : row.state === 'scheduled'
                        ? 'border-dashed border-primary bg-background'
                        : 'border-muted-foreground bg-muted',
                )}
                style={{
                  left: Math.min(from, to) + '%',
                  width: Math.max(0.4, Math.abs(to - from)) + '%',
                }}
              >
                <span
                  aria-hidden
                  className="absolute -left-1 top-1.5 size-2 rotate-45 border border-current bg-background"
                />
                <span
                  aria-hidden
                  className="absolute -right-1 top-1.5 size-2 rotate-45 border border-current bg-background"
                />
              </button>
            }
          />
          <TooltipContent
            className="max-w-[min(24rem,calc(100vw-24px))] space-y-2 break-words"
            collisionPadding={12}
          >
            {details.map(renderDetail)}
          </TooltipContent>
        </Tooltip>
      </td>
    </tr>
  );
}
