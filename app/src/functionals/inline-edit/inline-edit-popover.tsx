import { type ComponentProps, type ReactNode, useRef } from 'react';
import { Popover, PopoverContent } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import {
  type InlineEditIconPosition,
  InlineEditIconTrigger,
  InlineEditValueTrigger,
} from './inline-edit-trigger';
import { useInlineEditState } from './use-inline-edit-state';

/**
 * How the read-only value becomes an edit affordance:
 * - `value`: the value is the trigger (a tint and a pencil on hover). Default.
 * - `icon`: a pencil button beside the value is the trigger, so the value can
 *   stay a link.
 * - `bare`: the value is the trigger with no pencil, for a badge.
 */
export type InlineEditVariant = 'value' | 'icon' | 'bare';

export type InlineEditRenderProps<TValue> = {
  /** The value the editor opens on. */
  value: TValue;
  /** Closes the popover and saves `next`; nothing is sent when it is unchanged. */
  commit: (next: TValue) => void;
  /** Closes the popover without saving. */
  cancel: () => void;
  /**
   * Registers what a click outside the popover does. An editor that holds a
   * draft saves it then, as a title saves on blur; Escape always cancels.
   */
  setDismissHandler: (handler: (() => void) | null) => void;
};

export type InlineEditPopoverProps<TValue> = {
  value: TValue;
  /** The read-only rendering, also shown while a new value saves. */
  renderValue: (value: TValue) => ReactNode;
  /**
   * Saves the value. It rejects on failure: the API's reason is shown and the
   * previous value comes back. `previous` is the value it replaces.
   */
  onSave: (next: TValue, previous: TValue) => Promise<void>;
  /** What the trigger does, such as "Edit customer": its description and tooltip. */
  label: string;
  /** The name of the field, such as "Customer": the toast that confirms a save names it. */
  fieldLabel: string;
  isEqual?: (a: TValue, b: TValue) => boolean;
  /** The value is drawn as plain text, with no trigger: a session that may not edit it. */
  disabled?: boolean;
  /** Offers to put the previous value back from the toast. Default true. */
  undoable?: boolean;
  variant?: InlineEditVariant;
  /** Side of the value the pencil sits on: `start` suits a right-aligned row. */
  iconPosition?: InlineEditIconPosition;
  align?: 'start' | 'center' | 'end';
  className?: string;
  contentClassName?: string;
  children: (props: InlineEditRenderProps<TValue>) => ReactNode;
};

type PopoverChangeDetails = Parameters<
  NonNullable<ComponentProps<typeof Popover>['onOpenChange']>
>[1];

const COMMITTING_CLOSE_REASONS: ReadonlyArray<PopoverChangeDetails['reason']> =
  ['outside-press', 'focus-out', 'trigger-press'];

/**
 * In-place editing of one value of a detail card: the value keeps its look
 * and its place, and a click opens a small popover with the editor. Nothing
 * around it moves, so the card reads as it does when it is read-only.
 */
export function InlineEditPopover<TValue>({
  value,
  renderValue,
  onSave,
  label,
  fieldLabel,
  isEqual = Object.is,
  disabled = false,
  undoable = true,
  variant = 'value',
  iconPosition = 'start',
  align = 'end',
  className,
  contentClassName,
  children,
}: InlineEditPopoverProps<TValue>) {
  const state = useInlineEditState({
    value,
    onSave,
    isEqual,
    disabled,
    fieldLabel,
    undoable,
  });
  const anchor = useRef<HTMLElement | null>(null);
  const setAnchor = (node: HTMLElement | null) => {
    anchor.current = node;
  };

  if (disabled) {
    return <span className={className}>{renderValue(value)}</span>;
  }

  const handleOpenChange = (
    nextOpen: boolean,
    details: PopoverChangeDetails,
  ) => {
    if (nextOpen) {
      if (!state.isDisabled) {
        state.setOpen(true);
      }
      return;
    }
    if (COMMITTING_CLOSE_REASONS.includes(details.reason)) {
      state.dismiss();
    }
    state.close();
  };

  const triggerProps = {
    label,
    phase: state.phase,
    isSaving: state.isSaving,
    isDisabled: state.isDisabled,
    iconPosition,
    triggerRef: setAnchor,
    className,
    children: renderValue(state.displayed),
  };

  return (
    <Popover open={state.open} onOpenChange={handleOpenChange}>
      {variant === 'icon' ? (
        <InlineEditIconTrigger {...triggerProps} />
      ) : (
        <InlineEditValueTrigger {...triggerProps} bare={variant === 'bare'} />
      )}
      <PopoverContent
        anchor={anchor}
        align={align}
        aria-label={label}
        // Never wider than a phone's screen, whatever width the field asks for.
        className={cn('w-72 p-3', contentClassName, 'max-w-[calc(100vw-2rem)]')}
      >
        {children({
          value,
          commit: state.commit,
          cancel: state.close,
          setDismissHandler: state.setDismissHandler,
        })}
      </PopoverContent>
    </Popover>
  );
}
