import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  DASHBOARD_SUMMARY_RANGES,
  type DashboardSummaryRange,
  type StandingWindow,
} from '@/domains/instance-standing';
import { formatUtcDay } from '@/domains/instance-signals';

const PERIOD = 'Pages.Customers.Instances.Signals.period';

/**
 * Which sentence says what was really read. An organization keeps its usage
 * history and its audit trail for a limited time, so either can start after the
 * period does: the sentence names the dates each one is read from.
 */
function readSentence(window: StandingWindow) {
  const usageShort = window.usageHistoryDays < window.days;
  const auditShort = window.auditTrailDays < window.days;
  const key =
    usageShort && auditShort
      ? 'both'
      : usageShort
        ? 'usageShort'
        : auditShort
          ? 'auditShort'
          : 'full';

  return {
    key,
    values: {
      audit: formatUtcDay(window.auditTrailFrom),
      // Where the record that is not shortened starts: the period's own start.
      from: formatUtcDay(
        key === 'usageShort' ? window.auditTrailFrom : window.usageHistoryFrom,
      ),
      usage: formatUtcDay(window.usageHistoryFrom),
    },
  };
}

type StandingPeriodControlProps = {
  onChange: (range: DashboardSummaryRange) => void;
  value: DashboardSummaryRange;
  window: StandingWindow;
};

/**
 * The period the standing is read over: three buttons, one pressed, and a line
 * that says the window really read, since an organization's retention can make
 * it shorter than the period asked for.
 */
export function StandingPeriodControl({
  onChange,
  value,
  window,
}: StandingPeriodControlProps) {
  const { t } = useTranslation();
  const { key, values } = readSentence(window);

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div
        aria-label={t(`${PERIOD}.label`)}
        className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted p-1"
        role="group"
      >
        {DASHBOARD_SUMMARY_RANGES.map((range) => (
          <Button
            aria-pressed={range === value}
            className={
              range === value
                ? 'bg-background shadow-xs hover:bg-background'
                : ''
            }
            key={range}
            onClick={() => onChange(range)}
            size="sm"
            type="button"
            variant={range === value ? 'secondary' : 'ghost'}
          >
            {t(`${PERIOD}.${range}`)}
          </Button>
        ))}
      </div>
      <p
        className="text-xs text-muted-foreground"
        data-testid="standing-window"
      >
        {t(`${PERIOD}.read.${key}`, values)}
      </p>
    </div>
  );
}
