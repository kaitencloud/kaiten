import { Button, buttonVariants } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Check, ChevronsUpDown, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from '@/hooks/use-modal';
import { cn } from '@/lib/utils';
import {
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxPanel,
  ComboboxSearch,
  useComboboxFilter,
} from './ui/combobox';

export type ComboboxProps<TOption = unknown> = {
  disabled?: boolean;
  placeholder?: string;
  description?: string;
  searchPlaceholder: string;
  options: TOption[];
  value?: string;
  /**
   * What the trigger shows for a value that none of the options holds, in place of the value
   * itself: the name of a choice that the list, read again, no longer has.
   */
  valueLabel?: string;
  onSelect: (value: string) => void;
  getOptionLabel: (option: TOption) => string;
  getOptionValue: (option: TOption) => string;
  /**
   * When true, a free-form value typed in the search box can be committed as
   * the selected value (creatable combobox). The provided options act as
   * suggestions rather than an exhaustive list.
   */
  allowCustomValue?: boolean;
  /**
   * When true, a selected value can be taken back to the empty string.
   * Selecting an option is otherwise one-way: the list only offers other
   * options, so a field that is genuinely optional has no way back to "none"
   * once the user has picked something.
   *
   * Opt-in: on a required field the entry would offer a state the form
   * refuses anyway.
   */
  clearable?: boolean;
  /** Label of the clear entry. Defaults to the shared "None" translation. */
  clearLabel?: string;
  /**
   * What the field asks, ahead of what the trigger shows in the name a screen reader reads: a
   * trigger is named by its content otherwise, which is the placeholder or the value and says
   * nothing of what the field asks. The name still holds the visible text.
   */
  fieldLabel?: string;
  /** What describes the trigger and says it is invalid, for a form field to tie it to its help and its error. */
  id?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
};

export const getComboboxTriggerClassName = ({
  hasValue = true,
  multiLine = false,
}: {
  hasValue?: boolean;
  multiLine?: boolean;
} = {}) =>
  cn(
    buttonVariants({ size: 'default', variant: 'outline' }),
    // `min-w-0`: a field lays its control out in a grid, which a long value would widen past the
    // field it is in, as a flex item would.
    'w-full min-w-0 justify-between',
    !hasValue && 'text-muted-foreground',
    multiLine &&
      'h-auto min-h-9 flex-wrap justify-start whitespace-normal px-3 py-1.5 text-left',
  );

/**
 * What the list offers: the options, plus the "none" entry of a clearable field and the entry that
 * commits what was typed.
 */
type ComboboxEntry = {
  kind: 'option' | 'clear' | 'create';
  value: string;
  label: string;
};

export const Combobox = <TOption,>({
  disabled = false,
  placeholder,
  searchPlaceholder,
  options,
  value,
  valueLabel,
  onSelect,
  getOptionLabel,
  getOptionValue,
  allowCustomValue = false,
  clearable = false,
  clearLabel,
  fieldLabel,
  id,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
}: ComboboxProps<TOption>) => {
  const { t } = useTranslation();
  const { isOpen, open, close } = useModal();
  const [search, setSearch] = useState('');

  const handleSelect = (nextValue: string) => {
    onSelect(nextValue);
    setSearch('');
    close();
  };

  const selectedOption = value
    ? options.find((option) => getOptionValue(option) === value)
    : undefined;
  const displayValue = selectedOption
    ? getOptionLabel(selectedOption)
    : (value && valueLabel) || value || placeholder;

  // Nothing to clear when nothing is selected, so the entry only appears once
  // the field holds a value.
  const showClearOption = clearable && Boolean(value);

  const trimmedSearch = search.trim();
  const showCreateOption =
    allowCustomValue &&
    trimmedSearch !== '' &&
    !options.some((option) => getOptionValue(option) === trimmedSearch);

  const { contains } = useComboboxFilter();
  const entries: ComboboxEntry[] = [
    ...(showClearOption
      ? [
          {
            kind: 'clear' as const,
            value: '__clear__',
            label: clearLabel ?? t('Common.none', 'None'),
          },
        ]
      : []),
    ...options.map((option) => ({
      kind: 'option' as const,
      value: getOptionValue(option),
      label: getOptionLabel(option),
    })),
    ...(showCreateOption
      ? [
          {
            kind: 'create' as const,
            value: trimmedSearch,
            label: t('Common.useValue', { value: trimmedSearch }),
          },
        ]
      : []),
  ];

  const handleEntrySelect = (entry: ComboboxEntry | null) => {
    if (entry) {
      handleSelect(entry.kind === 'clear' ? '' : entry.value);
    }
  };

  const renderEntryIcon = (entry: ComboboxEntry) => {
    if (entry.kind === 'clear') {
      return <X className="mr-2 h-4 w-4" />;
    }

    if (entry.kind === 'create') {
      return <Plus className="mr-2 h-4 w-4" />;
    }

    return (
      <Check
        className={cn(
          'mr-2 h-4 w-4',
          entry.value === value ? 'opacity-100' : 'opacity-0',
        )}
      />
    );
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (disabled) {
      close();
      return;
    }

    if (!nextOpen) {
      setSearch('');
      close();
    } else {
      open();
    }
  };

  return (
    <Popover open={isOpen} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            disabled={disabled}
            id={id}
            aria-describedby={ariaDescribedBy}
            aria-invalid={ariaInvalid}
            aria-label={
              fieldLabel
                ? [fieldLabel, displayValue].filter(Boolean).join(' ')
                : undefined
            }
            aria-expanded={isOpen}
            aria-haspopup="listbox"
            className={getComboboxTriggerClassName({
              hasValue: Boolean(value),
            })}
          >
            <span className="min-w-0 truncate">{displayValue}</span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        }
      />
      <PopoverContent
        aria-label={searchPlaceholder}
        className="p-0 popover-content-full-width"
        align="start"
      >
        <ComboboxPanel<ComboboxEntry>
          items={entries}
          value={null}
          filter={(entry, query, itemToString) =>
            entry.kind === 'create' || contains(entry, query, itemToString)
          }
          itemToStringLabel={(entry) => entry.label}
          inputValue={search}
          onInputValueChange={(nextSearch, details) => {
            if (details.reason === 'input-change') {
              setSearch(nextSearch);
            }
          }}
          onValueChange={handleEntrySelect}
        >
          <ComboboxSearch placeholder={searchPlaceholder} />
          <ComboboxEmpty>{t('Common.noResults')}</ComboboxEmpty>
          <ComboboxList
            aria-label={searchPlaceholder}
            className="p-1 empty:p-0"
          >
            {(entry: ComboboxEntry) => (
              <ComboboxItem key={`${entry.kind}:${entry.value}`} value={entry}>
                {renderEntryIcon(entry)}
                {entry.label}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxPanel>
      </PopoverContent>
    </Popover>
  );
};
