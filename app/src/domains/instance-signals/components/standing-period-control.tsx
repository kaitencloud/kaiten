import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/segmented-control';
import {
  DASHBOARD_SUMMARY_RANGES,
  type DashboardSummaryRange,
  type StandingWindow,
  useCachedStandingWindow,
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
  /** What the group is called to assistive technology: the period of the standing, by default. */
  label?: string;
  onChange: (range: DashboardSummaryRange) => void;
  /** The period of the address. */
  value: DashboardSummaryRange;
  /** The window really read, once there is one: the tooltip of the selected period is drawn from it. */
  window?: StandingWindow | null;
};

const DAYS: Record<DashboardSummaryRange, number> = {
  '30d': 30,
  '7d': 7,
  '90d': 90,
};

/**
 * What a period covers, said in words: the window really read where it is known (the
 * selected period's, or that of a period already in the cache, which is never fetched to say
 * it), and else the days the period reads, with no date and no retention that are not known.
 */
function usePeriodText(
  range: DashboardSummaryRange,
  selected: boolean,
  window?: StandingWindow | null,
) {
  const { t } = useTranslation();
  const cached = useCachedStandingWindow(range);
  const known = selected && window?.range === range ? window : cached;
  const sentence = known ? readSentence(known) : null;

  return sentence
    ? t(`${PERIOD}.read.${sentence.key}`, sentence.values)
    : t(`${PERIOD}.last`, { count: DAYS[range] });
}

/**
 * The period the standing is read over: the console's segmented control, as the status choice
 * of the AI pricing page is (one bordered group at the height of the toolbar's controls, the
 * selected period filled, each period a button with its pressed state exposed), with a tooltip
 * on each period that says what it covers and is also its accessible description. It takes
 * only its own width, so that it goes on the line of a toolbar. The buttons depend on the
 * period of the address and on nothing that is read, so they never unmount, and a pending
 * mark shows while a period is read.
 */
export function StandingPeriodControl({
  isPending = false,
  label,
  onChange,
  value,
  window,
}: StandingPeriodControlProps) {
  const { t } = useTranslation();
  // One call for each period, in a fixed order.
  const texts: Record<DashboardSummaryRange, string> = {
    '30d': usePeriodText('30d', value === '30d', window),
    '7d': usePeriodText('7d', value === '7d', window),
    '90d': usePeriodText('90d', value === '90d', window),
  };

  return (
    <span className="inline-flex shrink-0 items-center gap-2">
      <SegmentedControl
        busy={isPending}
        label={label ?? t(`${PERIOD}.label`)}
        onChange={onChange}
        options={DASHBOARD_SUMMARY_RANGES.map((range) => ({
          description: texts[range],
          descriptionTestId:
            range === value ? 'standing-window' : `standing-window-${range}`,
          label: t(`${PERIOD}.${range}`),
          value: range,
        }))}
        value={value}
      />
      {isPending ? (
        <Loader2
          aria-hidden
          className="size-4 animate-spin text-muted-foreground"
          data-testid="standing-period-pending"
        />
      ) : null}
    </span>
  );
}
