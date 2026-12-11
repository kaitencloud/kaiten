import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  DASHBOARD_SUMMARY_RANGES,
  type DashboardSummaryRange,
  type StandingWindow,
} from '@/domains/instance-standing';
import { formatUtcDay } from '../logic/format';

const PERIOD = 'Features.InstanceSignals.period';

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
  /** True while the period pressed is being read: the buttons stay, and focus with them. */
  isPending?: boolean;
  onChange: (range: DashboardSummaryRange) => void;
  /** The period of the address. */
  value: DashboardSummaryRange;
  /** The window really read, once there is one: the sentence is drawn from it. */
  window?: StandingWindow | null;
};

/**
 * The period the standing is read over: three buttons, one pressed, and a line
 * that says the window really read, since an organization's retention can make
 * it shorter than the period asked for. The buttons depend on the period of the
 * address and on nothing that is read, so they never unmount; the line comes
 * once a window is known, and a pending mark shows while a period is read.
 */
export function StandingPeriodControl({
  isPending = false,
  onChange,
  value,
  window,
}: StandingPeriodControlProps) {
  const { t } = useTranslation();
  const sentence = window ? readSentence(window) : null;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div
        aria-busy={isPending || undefined}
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
        {isPending ? (
          <Loader2
            aria-hidden
            className="mr-1 size-4 animate-spin text-muted-foreground"
            data-testid="standing-period-pending"
          />
        ) : null}
      </div>
      {sentence ? (
        <p
          className="text-xs text-muted-foreground"
          data-testid="standing-window"
        >
          {t(`${PERIOD}.read.${sentence.key}`, sentence.values)}
        </p>
      ) : null}
    </div>
  );
}
