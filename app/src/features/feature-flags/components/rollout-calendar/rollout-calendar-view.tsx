import { useTranslation } from 'react-i18next';
import type { FeatureFlag } from '@/api-client';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { RolloutState } from '../../rollout/logic/flag-serving';
import { calendarAxis } from './calendar-axis';
import { CalendarLists } from './calendar-lists';
import {
  matchesRolloutState,
  type CalendarRow,
  type RolloutCalendarData,
} from './calendar-model';
import { RolloutCalendarRow } from './calendar-row';
import { formatCalendarDate } from './calendar-text';
import { CalendarTrack } from './calendar-track';

export function RolloutCalendarView({
  calendar,
  visibleFlags,
  state,
}: {
  calendar: RolloutCalendarData;
  visibleFlags: readonly FeatureFlag[];
  state?: RolloutState;
}) {
  const { t } = useTranslation();
  const axis = calendarAxis(calendar.rows, calendar.now);
  const ids = new Set(visibleFlags.map((flag) => flag.id));
  const stateRows = calendar.rows.filter((row) =>
    matchesRolloutState(row, state),
  );
  const rows = stateRows.filter((row) => ids.has(row.flag.id));
  const empty =
    calendar.rows.length === 0
      ? 'none'
      : stateRows.length === 0
        ? 'state'
        : 'search';
  const narrowed = {
    ...calendar,
    rows: calendar.rows.filter((row) => ids.has(row.flag.id)),
    fixed: calendar.fixed.filter((split) => ids.has(split.flag.id)),
  };
  function renderRow(row: CalendarRow) {
    return (
      <RolloutCalendarRow
        key={row.key}
        row={row}
        axis={axis}
        now={calendar.now}
      />
    );
  }
  return (
    <div className="min-w-0 space-y-4" data-testid="rollout-calendar">
      <div className="flex flex-wrap justify-between gap-2 text-sm text-muted-foreground">
        <p>
          {t('Pages.FeatureFlags.Calendar.summary', {
            count: rows.length,
            total: calendar.rows.length,
          })}
        </p>
        <p>
          {t('Pages.FeatureFlags.Calendar.asOf', {
            date: formatCalendarDate(calendar.now),
          })}
        </p>
      </div>
      {rows.length ? (
        <TooltipProvider>
          <div
            className="max-w-full overflow-x-auto rounded-lg border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            role="region"
            tabIndex={0}
            aria-label={t('Pages.FeatureFlags.Calendar.scroll')}
            data-testid="rollout-calendar-axis"
            data-from={axis.from}
            data-to={axis.to}
          >
            <table
              className="w-full min-w-[1000px] table-fixed text-sm"
              aria-label={t('Pages.FeatureFlags.Calendar.title')}
            >
              <colgroup>
                <col className="w-[240px]" />
                <col className="w-[230px]" />
                <col />
              </colgroup>
              <thead className="bg-muted/40">
                <tr className="h-16 text-left">
                  <th scope="col" className="p-4">
                    {t('Pages.FeatureFlags.Calendar.flagRule')}
                  </th>
                  <th scope="col" className="p-4">
                    {t('Pages.FeatureFlags.Calendar.standing')}
                  </th>
                  <th scope="col" className="relative font-normal">
                    <span className="sr-only">
                      {t('Pages.FeatureFlags.Calendar.axis', {
                        from: formatCalendarDate(axis.from),
                        to: formatCalendarDate(axis.to),
                        today: formatCalendarDate(calendar.now),
                      })}
                    </span>
                    <CalendarTrack axis={axis} now={calendar.now} header />
                  </th>
                </tr>
              </thead>
              <tbody>{rows.map(renderRow)}</tbody>
            </table>
          </div>
        </TooltipProvider>
      ) : (
        <p
          role="status"
          className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground"
        >
          {t(`Pages.FeatureFlags.Calendar.empty.${empty}`)}
        </p>
      )}
      <CalendarLists calendar={narrowed} />
    </div>
  );
}
