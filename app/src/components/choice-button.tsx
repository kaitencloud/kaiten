import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

type ChoiceButtonProps = {
  /** What the option means, under its label. */
  detail?: ReactNode;
  disabled?: boolean;
  label: string;
  onSelect: () => void;
  selected: boolean;
  /** A word on the right of the option, such as the unit a meter is sold in. */
  trailing?: ReactNode;
};

/**
 * One choice among a few a form offers, as a button that is pressed when chosen: the
 * shape of a price, how it is billed, what it meters, the type of a voucher. A choice
 * that cannot be made stays visible and says why, rather than vanishing.
 *
 * The reason is what a person reads the option for, so a choice that cannot be
 * made is disabled for what it does and not for what it says: it is not
 * disabled to the browser, which would take it out of the tab order and leave
 * its explanation to those who browse. Only its label is dimmed, since the
 * explanation under it has to stay readable.
 *
 * It is named by everything it shows, its label first, so that a person who
 * speaks to it by what they read on it is understood ("label in name").
 */
export function ChoiceButton({
  detail,
  disabled,
  label,
  onSelect,
  selected,
  trailing,
}: ChoiceButtonProps) {
  return (
    <button
      aria-disabled={disabled || undefined}
      aria-pressed={selected}
      className={cn(
        'flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left text-sm transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        selected ? 'border-primary bg-primary/10' : 'hover:bg-muted/50',
        disabled && 'cursor-not-allowed hover:bg-transparent',
      )}
      onClick={disabled ? undefined : onSelect}
      type="button"
    >
      <span className="min-w-0">
        <span className={cn('block font-medium', disabled && 'opacity-60')}>
          {label}
        </span>
        {detail ? (
          <span className="block text-xs text-muted-foreground">{detail}</span>
        ) : null}
      </span>
      {trailing ? <span className="shrink-0">{trailing}</span> : null}
    </button>
  );
}
