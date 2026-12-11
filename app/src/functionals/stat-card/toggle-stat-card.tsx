import { type ComponentProps, type ReactNode, useId } from 'react';
import { cn } from '@/lib/utils';
import { StatCard } from './stat-card';

// The label is a button stretched over the whole card, as the label of a card that
// leads somewhere is a link (`BillingHealthTile`): the card is one target, with
// the keyboard's ring drawn around it.
const BUTTON =
  'text-left underline-offset-4 outline-none after:absolute after:inset-0 hover:underline focus-visible:underline disabled:pointer-events-none disabled:no-underline';

type ToggleStatCardProps = Omit<
  ComponentProps<typeof StatCard>,
  'children' | 'onToggle'
> & {
  /** What the figure counts. The name of the button is the figure and this, `2 Terms expired`. */
  label: string;
  /** The figure. */
  value: number | string;
  /** The icon of the figure, a Lucide icon. */
  icon?: ReactNode;
  /** The tone of the icon and of the figure, as a class: a count is neutral until it holds something that needs attention. */
  tone?: string;
  helper?: ReactNode;
  /** Whether the list it counts is narrowed to what it counts. */
  pressed: boolean;
  /** Leads nowhere: a count of zero has nothing to narrow the list to, unless it is the one the list is narrowed to. */
  disabled?: boolean;
  onPress: () => void;
};

/**
 * A figure above a list that narrows the list to what it counts, and takes the
 * narrowing off when pressed again. The count and the rows it narrows to come from
 * one predicate, so they are the same set: this card only draws the toggle.
 *
 * The figure sits beside the button, not in it, so the button is named with both
 * (`aria-label`, which starts with the figure and holds the visible label), and the
 * figure is hidden from assistive technology as a second reading of the same thing.
 * The helper describes the button.
 */
export function ToggleStatCard({
  className,
  disabled,
  helper,
  icon,
  label,
  onPress,
  pressed,
  tone,
  value,
  ...props
}: ToggleStatCardProps) {
  const helperId = useId();

  return (
    <StatCard
      {...props}
      className={cn(
        'relative transition-colors',
        !disabled && 'hover:bg-muted/40',
        'has-[button:focus-visible]:ring-[3px] has-[button:focus-visible]:ring-ring/50',
        pressed && 'border-primary bg-primary-subtle/40',
        className,
      )}
    >
      <StatCard.Label>
        <button
          aria-describedby={helper ? helperId : undefined}
          aria-label={`${value} ${label}`}
          aria-pressed={pressed}
          className={BUTTON}
          disabled={disabled}
          onClick={onPress}
          type="button"
        >
          {label}
        </button>
      </StatCard.Label>
      {icon ? <StatCard.Icon className={tone}>{icon}</StatCard.Icon> : null}
      <StatCard.Value className={tone}>
        <span aria-hidden>{value}</span>
      </StatCard.Value>
      {helper ? (
        <StatCard.Helper>
          <span id={helperId}>{helper}</span>
        </StatCard.Helper>
      ) : null}
    </StatCard>
  );
}
