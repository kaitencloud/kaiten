import { CalendarFlagLink } from './calendar-flag-link';
import { useTranslation } from 'react-i18next';
import {
  upcomingRollouts,
  type FixedSplit,
  type RolloutCalendarData,
  type UpcomingEvent,
} from './calendar-model';
import {
  formatCalendarDate,
  formatRolloutPercentage,
  disabledSourceText,
  sourceName,
} from './calendar-text';

export function CalendarLists({ calendar }: { calendar: RolloutCalendarData }) {
  const { t } = useTranslation();
  const events = upcomingRollouts(calendar.rows, calendar.now);
  function renderEvent(event: UpcomingEvent) {
    return (
      <li
        key={event.row.key + ':' + event.kind}
        className="flex flex-wrap items-baseline justify-between gap-2 border-t py-3 text-sm"
      >
        <span>
          <CalendarFlagLink flag={event.row.flag} />
          <span className="block text-xs text-muted-foreground">
            {sourceName(event.row, t)}
          </span>
        </span>
        <span>
          {t(`Pages.FeatureFlags.Calendar.events.${event.kind}`)} ·{' '}
          {formatCalendarDate(event.at)}
        </span>
      </li>
    );
  }
  function renderSplit(split: FixedSplit) {
    const shares = split.shares
      .map((share) =>
        t('Pages.FeatureFlags.Calendar.fixedShare', {
          variant: share.variant,
          percent: formatRolloutPercentage(share.percent),
        }),
      )
      .join(' · ');
    return (
      <li key={split.key} className="border-t py-3 text-sm">
        <CalendarFlagLink flag={split.flag} />
        <p className="text-xs text-muted-foreground">{sourceName(split, t)}</p>
        <p>{shares || t('Pages.FeatureFlags.Calendar.noShares')}</p>
        {split.disabled ? (
          <p className="text-xs text-muted-foreground">
            {disabledSourceText(split, t)}
          </p>
        ) : null}
      </li>
    );
  }
  return (
    <div className="grid min-w-0 gap-4 xl:grid-cols-2">
      <section
        className="min-w-0 rounded-lg border p-4"
        aria-label={t('Pages.FeatureFlags.Calendar.upcoming')}
      >
        <h3 className="mb-3 font-medium">
          {t('Pages.FeatureFlags.Calendar.upcoming')}
        </h3>
        {events.length ? (
          <ul>{events.map(renderEvent)}</ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t('Pages.FeatureFlags.Calendar.noUpcoming')}
          </p>
        )}
      </section>
      <section
        className="min-w-0 rounded-lg border p-4"
        aria-label={t('Pages.FeatureFlags.Calendar.fixed')}
      >
        <h3 className="mb-3 font-medium">
          {t('Pages.FeatureFlags.Calendar.fixed')}
        </h3>
        <p className="mb-3 text-sm text-muted-foreground">
          {t('Pages.FeatureFlags.Calendar.fixedNote')}
        </p>
        {calendar.fixed.length ? (
          <ul>{calendar.fixed.map(renderSplit)}</ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t('Pages.FeatureFlags.Calendar.noFixed')}
          </p>
        )}
      </section>
    </div>
  );
}
