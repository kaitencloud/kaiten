import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

type LicenseMatrixChoiceFieldProps<T extends string> = {
  ariaLabel: string;
  /** The choices, in the order they are shown. */
  items: readonly T[];
  labels: Record<T, string>;
  onChange: (value: T) => void;
  value: T;
};

/**
 * One choice among a few, as the matrix's editors ask it: a row of toggles
 * that always keeps one pressed. A press on the one already chosen changes
 * nothing. The choices share the width, and their words wrap rather than
 * push the editor past a phone's screen.
 */
export function LicenseMatrixChoiceField<T extends string>({
  ariaLabel,
  items,
  labels,
  onChange,
  value,
}: LicenseMatrixChoiceFieldProps<T>) {
  function pick(next: unknown[]) {
    const picked = items.find((item) => item === next[0]);
    if (picked) onChange(picked);
  }

  function renderItem(item: T) {
    return (
      <ToggleGroupItem
        className="h-auto min-h-8 flex-1 py-1 whitespace-normal"
        key={item}
        value={item}
      >
        {labels[item]}
      </ToggleGroupItem>
    );
  }

  return (
    <ToggleGroup
      aria-label={ariaLabel}
      className="w-full"
      onValueChange={pick}
      size="sm"
      value={[value]}
      variant="outline"
    >
      {items.map(renderItem)}
    </ToggleGroup>
  );
}
