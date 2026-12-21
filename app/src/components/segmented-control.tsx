import { type ReactNode, useId } from 'react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

export type SegmentedControlOption<T extends string = string> = {
  /**
   * What the choice says, to read once someone has it: its tooltip (on hover and on the
   * focus of its button) and, for a screen reader, its accessible description, the tooltip
   * open or not. Without it the choice has neither.
   */
  description?: string;
  /** A test id for the text of the description, which is drawn for assistive technology only. */
  descriptionTestId?: string;
  label: ReactNode;
  value: T;
};

type SegmentedControlProps<T extends string> = {
  /** True while a choice is being applied: said to assistive technology, the buttons stay. */
  busy?: boolean;
  /** What the group is called to assistive technology. */
  label: string;
  /** Called with the choice pressed; pressing the chosen one again does nothing. */
  onChange: (value: T) => void;
  options: readonly SegmentedControlOption<T>[];
  /** The chosen option. */
  value: T;
};

/**
 * One choice among a few, side by side in one bordered group: the console's toggle group at
 * the height of the controls of a toolbar (the search field, the Filter and Columns buttons),
 * with the same corners, so that it sits on the line of a toolbar as one row of controls. The
 * chosen segment is filled and exposes its pressed state; the buttons stay mounted, so focus
 * stays on the one that was pressed. A group that stands alone in a card, a table cell or a
 * form takes the small `ToggleGroup` of `@/components/ui/toggle-group` instead.
 */
export function SegmentedControl<T extends string>({
  busy = false,
  label,
  onChange,
  options,
  value,
}: SegmentedControlProps<T>) {
  const base = useId();
  const idOf = (option: SegmentedControlOption<T>) => `${base}-${option.value}`;

  return (
    <>
      <ToggleGroup
        aria-busy={busy || undefined}
        aria-label={label}
        onValueChange={(next) => {
          const chosen = options.find((option) => option.value === next[0]);
          // Pressing the chosen segment leaves the group empty: it stays on it.
          if (chosen) {
            onChange(chosen.value);
          }
        }}
        size="default"
        value={[value]}
        variant="outline"
      >
        {options.map((option) => {
          const item = (
            <ToggleGroupItem
              aria-describedby={option.description ? idOf(option) : undefined}
              key={option.value}
              value={option.value}
            >
              {option.label}
            </ToggleGroupItem>
          );

          return option.description ? (
            <Tooltip key={option.value}>
              <TooltipTrigger render={item} />
              <TooltipContent className="max-w-xs whitespace-normal">
                {option.description}
              </TooltipContent>
            </Tooltip>
          ) : (
            item
          );
        })}
      </ToggleGroup>
      {/* Outside the group, so that the buttons stay its first and last children. */}
      {options.map((option) =>
        option.description ? (
          <span
            className="sr-only"
            data-testid={option.descriptionTestId}
            id={idOf(option)}
            key={option.value}
          >
            {option.description}
          </span>
        ) : null,
      )}
    </>
  );
}
