import { Check, LoaderCircle, Plus } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxPanel,
  ComboboxSearch,
  useComboboxFilter,
} from '@/components/ui/combobox';
import { cn } from '@/lib/utils';
import {
  InlineEditPopover,
  type InlineEditPopoverProps,
} from './inline-edit-popover';

type InlineSelectValue = string | null | undefined;

export type InlineSelectProps<TOption> = Omit<
  InlineEditPopoverProps<InlineSelectValue>,
  'children' | 'isEqual' | 'onSave'
> & {
  options: readonly TOption[];
  getOptionValue: (option: TOption) => string;
  /** The text the search matches, and the option's look without `renderOption`. */
  getOptionLabel: (option: TOption) => string;
  renderOption?: (option: TOption) => ReactNode;
  onSave: (next: string, previous: InlineSelectValue) => Promise<void>;
  /** Shows a search box. A short list reads better without one. */
  searchPlaceholder?: string;
  /** Lets a value typed in the search box be saved, as a creatable list does. */
  allowCustomValue?: boolean;
  isLoading?: boolean;
  /** A muted note under the list, such as what the change entails. */
  hint?: ReactNode;
};

type Entry = { value: string; label: string; content: ReactNode };

type OptionListProps = {
  entries: Entry[];
  value: InlineSelectValue;
  onSelect: (value: string) => void;
  listLabel: string;
};

function SelectedMark({ selected }: { selected: boolean }) {
  return (
    <Check
      aria-hidden
      className={cn('size-4', selected ? 'opacity-100' : 'opacity-0')}
    />
  );
}

/** A short list: one button per option, as the status of an instance has. */
function OptionButtons({
  entries,
  value,
  onSelect,
  listLabel,
}: OptionListProps) {
  function renderEntry(entry: Entry) {
    const selected = entry.value === value;

    return (
      <button
        key={entry.value}
        type="button"
        aria-pressed={selected}
        onClick={() => onSelect(entry.value)}
        className="flex items-center justify-between gap-3 rounded-sm px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent"
      >
        <span className="min-w-0 flex-1 truncate">{entry.content}</span>
        <SelectedMark selected={selected} />
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label={listLabel}
      className="flex flex-col gap-0.5 p-1"
    >
      {entries.map(renderEntry)}
    </div>
  );
}

type SearchableOptionsProps = OptionListProps & {
  searchPlaceholder: string;
  allowCustomValue: boolean;
};

/** A long list: a search box over the options, on `ComboboxPanel`. */
function SearchableOptions({
  entries,
  value,
  onSelect,
  listLabel,
  searchPlaceholder,
  allowCustomValue,
}: SearchableOptionsProps) {
  const { t } = useTranslation();
  const { contains } = useComboboxFilter();
  const [search, setSearch] = useState('');
  const typed = search.trim();
  const createEntry: Entry | null =
    allowCustomValue &&
    typed !== '' &&
    !entries.some(
      (entry) =>
        entry.value === typed ||
        entry.label.toLowerCase() === typed.toLowerCase(),
    )
      ? {
          value: typed,
          label: t('Common.useValue', { value: typed }),
          content: t('Common.useValue', { value: typed }),
        }
      : null;
  const items = createEntry ? [...entries, createEntry] : entries;

  function renderItem(entry: Entry) {
    return (
      <ComboboxItem key={entry.value} value={entry}>
        {entry === createEntry ? (
          <Plus aria-hidden className="size-4" />
        ) : (
          <SelectedMark selected={entry.value === value} />
        )}
        <span className="min-w-0 flex-1 truncate">{entry.content}</span>
      </ComboboxItem>
    );
  }

  return (
    <ComboboxPanel<Entry>
      items={items}
      value={null}
      filter={(entry, query, itemToString) =>
        entry === createEntry || contains(entry, query, itemToString)
      }
      itemToStringLabel={(entry) => entry.label}
      inputValue={search}
      onInputValueChange={(nextSearch, details) => {
        if (details.reason === 'input-change') {
          setSearch(nextSearch);
        }
      }}
      onValueChange={(entry) => {
        if (entry) {
          onSelect(entry.value);
        }
      }}
    >
      <ComboboxSearch placeholder={searchPlaceholder} />
      <ComboboxEmpty>{t('Common.noResults')}</ComboboxEmpty>
      <ComboboxList aria-label={listLabel} className="p-1 empty:p-0">
        {renderItem}
      </ComboboxList>
    </ComboboxPanel>
  );
}

type SelectBodyProps = OptionListProps & {
  searchPlaceholder?: string;
  allowCustomValue: boolean;
  isLoading: boolean;
  hint?: ReactNode;
};

function SelectOptions({
  searchPlaceholder,
  allowCustomValue,
  isLoading,
  ...listProps
}: Omit<SelectBodyProps, 'hint'>) {
  if (isLoading) {
    return (
      <div className="flex justify-center py-6">
        <LoaderCircle
          aria-hidden
          className="size-4 animate-spin text-muted-foreground"
        />
      </div>
    );
  }

  return searchPlaceholder ? (
    <SearchableOptions
      {...listProps}
      searchPlaceholder={searchPlaceholder}
      allowCustomValue={allowCustomValue}
    />
  ) : (
    <OptionButtons {...listProps} />
  );
}

function SelectBody({ hint, ...optionsProps }: SelectBodyProps) {
  return (
    <div className="flex flex-col">
      <SelectOptions {...optionsProps} />
      {hint ? (
        <p className="border-t px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * One choice saved at the first click: the value opens a list, and picking an
 * option saves it. `searchPlaceholder` adds a search box for a long list, and
 * `allowCustomValue` accepts a typed value.
 */
export function InlineSelect<TOption>({
  options,
  getOptionValue,
  getOptionLabel,
  renderOption,
  onSave,
  searchPlaceholder,
  allowCustomValue = false,
  isLoading = false,
  hint,
  contentClassName,
  ...popoverProps
}: InlineSelectProps<TOption>) {
  const entries = options.map((option) => ({
    value: getOptionValue(option),
    label: getOptionLabel(option),
    content: renderOption ? renderOption(option) : getOptionLabel(option),
  }));

  return (
    <InlineEditPopover<InlineSelectValue>
      {...popoverProps}
      onSave={(next, previous) => onSave(next ?? '', previous)}
      contentClassName={cn('w-64 p-0', contentClassName)}
    >
      {({ value, commit }) => (
        <SelectBody
          entries={entries}
          value={value}
          onSelect={commit}
          listLabel={popoverProps.fieldLabel}
          searchPlaceholder={searchPlaceholder}
          allowCustomValue={allowCustomValue}
          isLoading={isLoading}
          hint={hint}
        />
      )}
    </InlineEditPopover>
  );
}
