import { useTranslation } from 'react-i18next';
import { formatUtcDay, formatUtcMoment } from '../logic/format';
import {
  type InstanceReading,
  lastActivityAt,
  type StandingWindow,
} from '@/domains/instance-standing';

/**
 * What a window leaves unsaid: no accepted report or read since the day it starts.
 * The two records are read from their own starts, and the sentence names both when
 * they differ. It is not "never": an organization keeps each record for a limited
 * time.
 */
export function NoActivityInWindow({ window }: { window: StandingWindow }) {
  const { t } = useTranslation();
  const usage = formatUtcDay(window.usageHistoryFrom);
  const audit = formatUtcDay(window.auditTrailFrom);

  return (
    <span className="text-sm text-muted-foreground">
      {usage === audit
        ? t('Features.InstanceSignals.activity.noneSame', { date: usage })
        : t('Features.InstanceSignals.activity.noneApart', { audit, usage })}
    </span>
  );
}

/**
 * The latest accepted report or entitlement read inside the window. When there is
 * none, the window says since when: an organization keeps each record for a
 * limited time, so nothing in the window is not "never". The two records are
 * read from their own starts, and the sentence names both when they differ.
 */
export function LastActivityText({
  reading,
  window,
}: {
  reading: InstanceReading;
  window: StandingWindow;
}) {
  const { t } = useTranslation();
  const at = lastActivityAt(reading);

  if (at === null) {
    return <NoActivityInWindow window={window} />;
  }
  const reportIsLatest = at === reading.lastReportAt;

  return (
    <div className="flex flex-col items-start">
      <span className="whitespace-nowrap text-sm tabular-nums">
        {formatUtcMoment(at)}
      </span>
      <span className="text-xs text-muted-foreground">
        {t(
          `Features.InstanceSignals.activity.${reportIsLatest ? 'report' : 'read'}`,
        )}
      </span>
    </div>
  );
}
