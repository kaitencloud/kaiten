import { type ComponentProps, useRef, useState } from 'react';
import { type ComboboxChipsInput, useComboboxFilter } from './combobox';
import { tagsInputEvents } from './tags-input-events';

type InputProps = ComponentProps<typeof ComboboxChipsInput>;

/** What the owner of the tags answers when asked to add candidates to the tags it holds. */
export type TagsAdded<Refusal> = {
  /** The tags after the candidates that were taken. */
  tags: string[];
  /** Why the first candidate that was refused was, when one was. */
  refusal: Refusal | null;
  /** The candidates from the refused one on, as they were given: they stay to be typed again. */
  unprocessed: string[];
};

/** The sentences a screen reader hears when the tags change, in the reader's language. */
export type TagsAnnouncements = {
  added: (tags: string[], total: number) => string;
  removed: (tags: string[], total: number) => string;
};

type UseTagsInputOptions<Refusal> = {
  announce: TagsAnnouncements;
  /** Decides which of the candidates join the tags, and says why one does not. */
  onAdd: (
    current: readonly string[],
    candidates: readonly string[],
  ) => TagsAdded<Refusal>;
  onBlur?: InputProps['onBlur'];
  onChange: (tags: string[]) => void;
  onKeyDown?: InputProps['onKeyDown'];
  /** Called with what is typed, each time it changes. */
  onTextChange?: (text: string) => void;
  suggestions: readonly string[];
  value: string[];
};

// The list shows at most this many tags, so that it never scrolls: typing narrows it, and a
// list that scrolls without a way into it by keyboard is not one a keyboard can use.
const MAX_SUGGESTIONS = 8;

/**
 * The list of suggestions: which tags it shows for what is typed, whether it is open, and
 * what the combobox reports of it. `justAdded` and `highlighted` are read by the key handlers.
 */
function useSuggestionList(
  suggestions: readonly string[],
  value: readonly string[],
  text: string,
) {
  const { contains } = useComboboxFilter();
  const [open, setOpen] = useState(false);
  // Whether the person moved onto a suggestion: Enter then picks it instead of adding the text.
  const highlighted = useRef(false);
  // Whether the last change of the text ended a tag: the combobox then asks for its list
  // because the input holds a character, a comma that is gone by the time it asks.
  const justAdded = useRef(false);
  const available = suggestions.filter((tag) => !value.includes(tag));
  const shown = available
    .filter((tag) => contains(tag, text))
    .slice(0, MAX_SUGGESTIONS);

  return {
    available,
    highlighted,
    isOpen: open && shown.length > 0,
    justAdded,
    onItemHighlighted: (item: string | undefined) => {
      highlighted.current = item !== undefined;
    },
    onOpenChange: (next: boolean, details: { reason: string }) => {
      if (next && details.reason === 'input-change' && justAdded.current) {
        return;
      }
      setOpen(next);
    },
    putAway: () => setOpen(false),
    shown,
  };
}

/**
 * The behaviour of a field of tags built on the Combobox of Base UI, which takes only the
 * items it lists: the typed text is read here, the tags are `value`, and what Base UI reports
 * (its change reasons, its handler to prevent) stays here and in `tags-input-events.ts`, which
 * holds what the keys and the input do. It returns the props of the root and of the input, the
 * refusal of the last add, and the sentence to announce.
 */
export function useTagsInput<Refusal>({
  announce,
  onAdd,
  onBlur,
  onChange,
  onKeyDown,
  onTextChange,
  suggestions,
  value,
}: UseTagsInputOptions<Refusal>) {
  const [text, setText] = useState('');
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const list = useSuggestionList(suggestions, value, text);

  function changeText(next: string) {
    setText(next);
    onTextChange?.(next);
  }

  // Adds the candidates and keeps the ones that were refused, with the reason.
  function add(candidates: readonly string[]) {
    const added = onAdd(value, candidates);
    const taken = added.tags.filter((tag) => !value.includes(tag));
    if (added.tags.length !== value.length) {
      onChange(added.tags);
    }
    if (taken.length > 0) {
      setAnnouncement(announce.added(taken, added.tags.length));
    }
    setRefusal(added.refusal);

    return added;
  }

  // What is typed is added, and the list of suggestions is put away until the next key.
  function addTyped() {
    if (!add([text]).refusal) {
      changeText('');
      list.putAway();
    }
  }

  // The value changes by a suggestion that was picked, or a chip that was taken back.
  function handleValueChange(next: string[]) {
    const picked = next.filter((tag) => !value.includes(tag));
    if (picked.length > 0) {
      add(picked);
      changeText('');
      return;
    }
    const removed = value.filter((tag) => !next.includes(tag));
    if (removed.length > 0) {
      setAnnouncement(announce.removed(removed, next.length));
    }
    setRefusal(null);
    onChange(next);
  }

  const events = tagsInputEvents({
    add,
    addTyped,
    changeText,
    clearRefusal: () => setRefusal(null),
    list,
    onBlur,
    onKeyDown,
    text,
  });

  return {
    announcement,
    input: events.input,
    refusal,
    root: {
      filteredItems: list.shown,
      inputValue: text,
      items: list.available,
      multiple: true as const,
      onInputValueChange: events.onInputValueChange,
      onItemHighlighted: list.onItemHighlighted,
      onOpenChange: list.onOpenChange,
      onValueChange: handleValueChange,
      open: list.isOpen,
      value,
    },
  };
}
