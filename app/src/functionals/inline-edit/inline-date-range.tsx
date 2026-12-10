import { addMonths, addYears, differenceInCalendarDays } from 'date-fns';
import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { formatDate } from '@/lib/format-date';
import { cn } from '@/lib/utils';
import { InlineEditFooter } from './inline-edit-footer';
import {
  InlineEditPopover,
  type InlineEditPopoverProps,
} from './inline-edit-popover';
import { useCommitOnDismiss } from './use-commit-on-dismiss';

export type InlineDateRangeValue = { from: Date; to: Date };

export type InlineDateRangeProps = Omit<
  InlineEditPopoverProps<InlineDateRangeValue>,
  'children' | 'isEqual'
> & {
  startLabel: string;
  endLabel: string;
  /** Adds "+1 month" and "+1 year" to push the end date, for a renewal. */
  showExtendShortcuts?: boolean;
};

type Edge = 'from' | 'to';

const isSameRange = (a: InlineDateRangeValue, b: InlineDateRangeValue) =>
  a.from.getTime() === b.from.getTime() && a.to.getTime() === b.to.getTime();

// The bounds are instants: a picked day keeps the time of day of the bound it
// replaces, which a calendar day alone would set to midnight.
const withTimeOf = (day: Date, source: Date) => {
  const next = new Date(day);
  next.setHours(
    source.getHours(),
    source.getMinutes(),
    source.getSeconds(),
    source.getMilliseconds(),
  );
  return next;
};

const CALENDAR_START = new Date(2000, 0, 1);
const CALENDAR_END = new Date(2100, 11, 31);

type RangeEdgeButtonProps = {
  label: string;
  date: Date;
  isActive: boolean;
  onSelect: () => void;
};

/** One bound of the range: shows its date and picks it for the calendar. */
function RangeEdgeButton({
  label,
  date,
  isActive,
  onSelect,
}: RangeEdgeButtonProps) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isActive}
      className={cn(
        'flex min-w-0 flex-1 flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
        isActive
          ? 'border-primary/40 bg-primary/5'
          : 'border-border hover:bg-muted',
      )}
    >
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="truncate text-sm font-medium tabular-nums">
        {formatDate(date, { dateStyle: 'medium' })}
      </span>
    </button>
  );
}

type RangeCalendarProps = {
  draft: InlineDateRangeValue;
  edge: Edge;
  month: Date;
  onMonthChange: (month: Date) => void;
  onPickDay: (day: Date | undefined) => void;
};

/** One calendar for the active bound, with the whole range tinted. */
function RangeCalendar({
  draft,
  edge,
  month,
  onMonthChange,
  onPickDay,
}: RangeCalendarProps) {
  return (
    <Calendar
      mode="single"
      required
      selected={draft[edge]}
      onSelect={onPickDay}
      month={month}
      onMonthChange={onMonthChange}
      captionLayout="dropdown"
      startMonth={CALENDAR_START}
      endMonth={CALENDAR_END}
      modifiers={{ inRange: { from: draft.from, to: draft.to } }}
      modifiersClassNames={{
        inRange: '[&_button:not([data-selected-single=true])]:bg-muted/70',
      }}
      // A bound never crosses the other.
      disabled={edge === 'from' ? { after: draft.to } : { before: draft.from }}
      className="mx-auto"
    />
  );
}

function ExtendEndShortcuts({
  onExtend,
}: {
  onExtend: (extend: (date: Date) => Date) => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="flex items-center gap-1.5 px-3 pb-3">
      <span className="mr-auto text-xs text-muted-foreground">
        {t('Functionals.InlineEdit.extendBy')}
      </span>
      <Button
        type="button"
        size="xs"
        variant="outline"
        onClick={() => onExtend((date) => addMonths(date, 1))}
      >
        {t('Functionals.InlineEdit.plusOneMonth')}
      </Button>
      <Button
        type="button"
        size="xs"
        variant="outline"
        onClick={() => onExtend((date) => addYears(date, 1))}
      >
        {t('Functionals.InlineEdit.plusOneYear')}
      </Button>
    </div>
  );
}

type DateRangeEditorProps = Pick<
  InlineDateRangeProps,
  'startLabel' | 'endLabel' | 'showExtendShortcuts'
> & {
  initialValue: InlineDateRangeValue;
  onCommit: (value: InlineDateRangeValue) => void;
  onCancel: () => void;
  setDismissHandler: (handler: (() => void) | null) => void;
};

function DateRangeEditor({
  startLabel,
  endLabel,
  showExtendShortcuts = false,
  initialValue,
  onCommit,
  onCancel,
  setDismissHandler,
}: DateRangeEditorProps) {
  const { t } = useTranslation();
  // A renewal moves the end, so the end is the bound edited first.
  const [edge, setEdge] = useState<Edge>('to');
  const [draft, setDraft] = useState(initialValue);
  const [month, setMonth] = useState(initialValue.to);
  const isValid = draft.from.getTime() < draft.to.getTime();
  const canCommit = isValid && !isSameRange(draft, initialValue);

  // An inverted range is dropped on a click outside, never saved.
  useCommitOnDismiss({ setDismissHandler, draft, canCommit, onCommit });

  const selectEdge = (next: Edge) => {
    setEdge(next);
    setMonth(draft[next]);
  };

  const pickDay = (day: Date | undefined) => {
    if (day) {
      setDraft((current) => ({
        ...current,
        [edge]: withTimeOf(day, current[edge]),
      }));
    }
  };

  const extendEnd = (extend: (date: Date) => Date) => {
    const to = extend(draft.to);
    setEdge('to');
    setMonth(to);
    setDraft((current) => ({ ...current, to }));
  };

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 p-3 pb-0">
        <RangeEdgeButton
          label={startLabel}
          date={draft.from}
          isActive={edge === 'from'}
          onSelect={() => selectEdge('from')}
        />
        <ArrowRight
          aria-hidden
          className="size-3.5 shrink-0 text-muted-foreground"
        />
        <RangeEdgeButton
          label={endLabel}
          date={draft.to}
          isActive={edge === 'to'}
          onSelect={() => selectEdge('to')}
        />
      </div>
      <RangeCalendar
        draft={draft}
        edge={edge}
        month={month}
        onMonthChange={setMonth}
        onPickDay={pickDay}
      />
      {showExtendShortcuts ? <ExtendEndShortcuts onExtend={extendEnd} /> : null}
      <InlineEditFooter
        className="border-t p-3"
        hint={
          isValid
            ? t('Functionals.InlineEdit.dayCount', {
                count: differenceInCalendarDays(draft.to, draft.from),
              })
            : null
        }
        submitLabel={t('Common.apply')}
        canSubmit={canCommit}
        onSubmit={() => onCommit(draft)}
        onCancel={onCancel}
      />
    </div>
  );
}

/**
 * A period edited in place: two bounds pick which one the calendar edits, so
 * a year-long period never pages through two months at a time. Applied with
 * the button or a click outside; Escape discards.
 */
export function InlineDateRange({
  startLabel,
  endLabel,
  showExtendShortcuts,
  contentClassName,
  ...popoverProps
}: InlineDateRangeProps) {
  return (
    <InlineEditPopover<InlineDateRangeValue>
      {...popoverProps}
      isEqual={isSameRange}
      contentClassName={cn('w-80 p-0', contentClassName)}
    >
      {({ value, commit, cancel, setDismissHandler }) => (
        <DateRangeEditor
          startLabel={startLabel}
          endLabel={endLabel}
          showExtendShortcuts={showExtendShortcuts}
          initialValue={value}
          onCommit={commit}
          onCancel={cancel}
          setDismissHandler={setDismissHandler}
        />
      )}
    </InlineEditPopover>
  );
}
