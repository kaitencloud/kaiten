import { PopoverTrigger } from '@/components/ui/popover';
import { Check, LoaderCircle, Pencil } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { cn } from '@/lib/utils';
import type { InlineEditPhase } from './use-inline-edit-state';

export type InlineEditIconPosition = 'start' | 'end';

// Shown when the row (`DetailCard.Row`), the value or the trigger is hovered
// or focused; always shown on a touch screen, where nothing hovers.
const REVEAL_ON_INTENT =
  'opacity-0 transition-opacity group-hover/detail-row:opacity-100 group-hover/inline-edit:opacity-100 group-focus-visible/inline-edit:opacity-100 group-data-[popup-open]/inline-edit:opacity-100 [@media(hover:none)]:opacity-100';

// The pencil and the save status sit outside the value's box, beside its
// first line, so the value keeps the place it has when it is read-only.
const ICON_SLOT = {
  start: 'absolute top-2.5 right-full mr-1.5 -translate-y-1/2',
  end: 'absolute top-2.5 left-full ml-1.5 -translate-y-1/2',
} as const;

// The hover tint is a pseudo-element around the value and its pencil. Padding
// or negative margins on the button would change the width its parent
// measures, and wrap the value.
const VALUE_PILL = {
  start: 'before:-left-7 before:-right-2',
  end: 'before:-left-2 before:-right-7',
} as const;

const ICON_BUTTON_SLOT = {
  start: 'absolute top-2.5 right-full mr-1 -translate-y-1/2',
  end: 'absolute top-2.5 left-full ml-1 -translate-y-1/2',
} as const;

type PhaseIconProps = { phase: InlineEditPhase; className?: string };

function PhaseIcon({ phase, className }: PhaseIconProps) {
  if (phase === 'saving') {
    return (
      <LoaderCircle
        aria-hidden
        className={cn(
          'size-3.5 shrink-0 animate-spin text-muted-foreground',
          className,
        )}
      />
    );
  }

  if (phase === 'saved') {
    return (
      <Check
        aria-hidden
        className={cn(
          'size-3.5 shrink-0 text-success-subtle-foreground animate-in fade-in-0 zoom-in-50',
          className,
        )}
      />
    );
  }

  return (
    <Pencil
      aria-hidden
      className={cn(
        'size-3.5 shrink-0 text-muted-foreground',
        REVEAL_ON_INTENT,
        className,
      )}
    />
  );
}

export type InlineEditTriggerProps = {
  /** What the trigger does, such as "Edit customer". */
  label: string;
  phase: InlineEditPhase;
  isSaving: boolean;
  isDisabled: boolean;
  iconPosition: InlineEditIconPosition;
  /** Receives the element the popover opens against. */
  triggerRef: (node: HTMLElement | null) => void;
  className?: string;
  children: ReactNode;
};

/**
 * The value is the button: a tint and a pencil appear on hover, and the value
 * does not move. The button is named by the value it shows, as a title is, and
 * described by what it does (WCAG 2.5.3, label in name).
 */
export function InlineEditValueTrigger({
  label,
  phase,
  isSaving,
  isDisabled,
  iconPosition,
  triggerRef,
  className,
  bare = false,
  children,
}: InlineEditTriggerProps & { bare?: boolean }) {
  const descriptionId = useId();
  // A badge-like value has no pencil; its save status goes after it.
  const iconSide = bare ? 'end' : iconPosition;

  return (
    <>
      <PopoverTrigger
        ref={triggerRef}
        disabled={isDisabled}
        aria-describedby={descriptionId}
        aria-busy={isSaving || undefined}
        title={label}
        className={cn(
          'group/inline-edit relative inline-flex max-w-full min-w-0 cursor-pointer text-inherit outline-none disabled:cursor-default',
          bare
            ? 'rounded-md transition-[background-color,box-shadow] hover:bg-muted hover:ring-4 hover:ring-muted focus-visible:ring-2 focus-visible:ring-ring/50 disabled:hover:bg-transparent disabled:hover:ring-0'
            : [
                'before:pointer-events-none before:absolute before:-inset-y-1 before:rounded-md before:bg-muted before:opacity-0 before:transition-opacity',
                'hover:before:opacity-100 focus-visible:before:opacity-100 focus-visible:before:ring-2 focus-visible:before:ring-ring/50 data-[popup-open]:before:opacity-100 disabled:before:opacity-0',
                VALUE_PILL[iconPosition],
              ],
          className,
        )}
      >
        <span
          className={cn(
            // Positioned, so that it paints above the tint.
            'relative min-w-0',
            iconPosition === 'end' ? 'text-left' : 'text-right',
            isSaving && 'opacity-60',
          )}
        >
          {children}
        </span>
        {bare && phase === 'idle' ? null : (
          <PhaseIcon phase={phase} className={ICON_SLOT[iconSide]} />
        )}
      </PopoverTrigger>
      {/* Outside the button, so that it describes the button and does not name
        it; `hidden` keeps it out of the reading order. */}
      <span id={descriptionId} hidden>
        {label}
      </span>
    </>
  );
}

/**
 * Only a pencil button is the trigger, so the value beside it can stay a link.
 * The popover opens against the value.
 */
export function InlineEditIconTrigger({
  label,
  phase,
  isSaving,
  isDisabled,
  iconPosition,
  triggerRef,
  className,
  children,
}: InlineEditTriggerProps) {
  return (
    <span
      ref={triggerRef}
      className={cn('relative inline-flex max-w-full min-w-0', className)}
    >
      <PopoverTrigger
        disabled={isDisabled}
        aria-label={label}
        aria-busy={isSaving || undefined}
        title={label}
        className={cn(
          'group/inline-edit inline-flex size-6 cursor-pointer items-center justify-center rounded-md outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-default disabled:hover:bg-transparent data-[popup-open]:bg-muted',
          ICON_BUTTON_SLOT[iconPosition],
        )}
      >
        <PhaseIcon phase={phase} />
      </PopoverTrigger>
      <span className={cn('min-w-0', isSaving && 'opacity-60')}>
        {children}
      </span>
    </span>
  );
}
