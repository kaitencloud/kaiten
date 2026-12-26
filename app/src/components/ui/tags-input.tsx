import {
  type ComponentProps,
  useEffect,
  useId,
  useRef,
} from 'react';
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from './combobox';
import {
  type TagsAdded,
  type TagsAnnouncements,
  useTagsInput,
} from './use-tags-input';

type InputProps = ComponentProps<typeof ComboboxChipsInput>;

type TagsInputProps<Refusal> = Omit<
  InputProps,
  'children' | 'defaultValue' | 'onChange' | 'value'
> & {
  /** The sentences a screen reader hears when tags are added or taken back. */
  announce: TagsAnnouncements;
  /** The sentence that says why a refusal kept a candidate out. */
  describeRefusal: (refusal: Refusal) => string;
  /** The names of the parts that have none of their own text. */
  labels: {
    /** The name of the remove button of a tag. */
    remove: (tag: string) => string;
    /** The name of the group of chips, given while there are some. */
    selected: string;
    /** The name of the list of suggestions. */
    suggestions: string;
  };
  /** Decides which candidates join the tags, and why one does not. */
  onAdd: (
    current: readonly string[],
    candidates: readonly string[],
  ) => TagsAdded<Refusal>;
  /** Called with the tags after each change. */
  onChange: (tags: string[]) => void;
  /** Called with what is typed, each time it changes. */
  onTextChange?: (text: string) => void;
  /** The test id of the paragraph that says why a candidate was refused. */
  refusalTestId?: string;
  /** Tags offered while one is typed. */
  suggestions?: readonly string[];
  /** The tags, in the order they were added. */
  value: string[];
};

/** No suggestions, as one list that stays the same between two renders: what a field offers before it knows any. */
export const NO_SUGGESTIONS: readonly string[] = [];

/**
 * Tags as chips in an input. A tag is typed and added with Enter or a comma, or picked from
 * the suggestions; Backspace in an empty input takes the last one back, and each chip has a
 * button that removes it. `onAdd` decides what is taken: a candidate it refuses stays in the
 * input and the reason is said under it, in an alert that is scrolled into view, until the
 * text changes. A tag left typed when the focus moves on is added if it can be. Each change
 * of the tags is announced in a polite live region. The other props go to the input, which is
 * where a form field puts the id and the aria attributes of its label and its help.
 */
export function TagsInput<Refusal>({
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  announce,
  describeRefusal,
  labels,
  onAdd,
  onBlur,
  onChange,
  onKeyDown,
  onTextChange,
  placeholder,
  refusalTestId,
  suggestions = NO_SUGGESTIONS,
  value,
  ...inputProps
}: TagsInputProps<Refusal>) {
  const reasonId = useId();
  const anchor = useComboboxAnchor();
  const refusalElement = useRef<HTMLParagraphElement>(null);
  const { announcement, input, refusal, root } = useTagsInput({
    announce,
    onAdd,
    onBlur,
    onChange,
    onKeyDown,
    onTextChange,
    suggestions,
    value,
  });

  // A refusal at the foot of a panel that scrolls can be out of sight.
  useEffect(() => {
    if (refusal) {
      refusalElement.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [refusal]);

  function renderChip(tag: string) {
    return (
      <ComboboxChip key={tag} removeLabel={labels.remove(tag)}>
        {tag}
      </ComboboxChip>
    );
  }

  return (
    <>
      <Combobox {...root}>
        <ComboboxChips
          aria-label={value.length > 0 ? labels.selected : undefined}
          ref={anchor}
        >
          <ComboboxValue>
            {(selected: string[]) => (
              <>
                {selected.map(renderChip)}
                <ComboboxChipsInput
                  {...inputProps}
                  {...input}
                  aria-describedby={
                    [describedBy, refusal ? reasonId : undefined]
                      .filter(Boolean)
                      .join(' ') || undefined
                  }
                  aria-invalid={refusal ? true : invalid}
                  placeholder={selected.length === 0 ? placeholder : undefined}
                />
              </>
            )}
          </ComboboxValue>
        </ComboboxChips>
        <ComboboxContent anchor={anchor}>
          <ComboboxList aria-label={labels.suggestions}>
            {(tag: string) => (
              <ComboboxItem key={tag} value={tag}>
                {tag}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <span className="sr-only" data-slot="tags-input-status" role="status">
        {announcement}
      </span>
      {refusal ? (
        <p
          className="text-[0.8rem] font-medium text-destructive-subtle-foreground"
          data-slot="tags-input-refusal"
          data-testid={refusalTestId}
          id={reasonId}
          ref={refusalElement}
          role="alert"
        >
          {describeRefusal(refusal)}
        </p>
      ) : null}
    </>
  );
}
