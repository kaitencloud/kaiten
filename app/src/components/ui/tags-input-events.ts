import type { ComponentProps, RefObject } from 'react';
import type { ComboboxChipsInput } from './combobox';

type InputProps = ComponentProps<typeof ComboboxChipsInput>;
type KeyDown = NonNullable<InputProps['onKeyDown']>;

/** What the events of the input need of the field that holds the tags. */
type TagsInputEventsOptions = {
  /**
   * Adds the candidates, and keeps from the first one refused on as `unprocessed`: `refusal`
   * is set when one was refused.
   */
  add: (candidates: readonly string[]) => {
    refusal: unknown;
    unprocessed: string[];
  };
  /** Adds what is typed, and empties the text when it was taken. */
  addTyped: () => void;
  changeText: (text: string) => void;
  /** Forgets why the last candidate was refused. */
  clearRefusal: () => void;
  /** The list of suggestions, which the keys and a comma that ends a tag answer to. */
  list: {
    /** Whether the person moved onto a suggestion: Enter then picks it. */
    highlighted: RefObject<boolean>;
    isOpen: boolean;
    /** Whether the last change of the text ended a tag. */
    justAdded: RefObject<boolean>;
    putAway: () => void;
  };
  onBlur?: InputProps['onBlur'];
  onKeyDown?: InputProps['onKeyDown'];
  /** What is typed. */
  text: string;
};

/**
 * What the input of a field of tags does with what the person does in it: a comma that ends a
 * tag, Enter that adds the text, Escape that is left to the dialog, and the focus that moves on.
 * What Base UI reports (its change reasons, its handler to prevent) is read here, and the
 * field decides what is taken (`add`).
 */
export function tagsInputEvents({
  add,
  addTyped,
  changeText,
  clearRefusal,
  list,
  onBlur,
  onKeyDown,
  text,
}: TagsInputEventsOptions) {
  // The text is the person's: only what they type changes it, and not the combobox, which
  // would empty it as the list closes and so lose a tag that was refused. A comma ends a tag
  // whatever way it came in, typed, pasted or from a phone keyboard: what is before it is
  // added, and what is after it stays to be typed.
  function onInputValueChange(next: string, details: { reason: string }) {
    if (details.reason !== 'input-change') {
      return;
    }
    list.justAdded.current = false;
    clearRefusal();
    if (!next.includes(',')) {
      changeText(next);
      return;
    }
    const candidates = next.split(',');
    const rest = candidates.pop() ?? '';
    const added = add(candidates);
    changeText(
      [...added.unprocessed, ...(rest === '' ? [] : [rest])].join(','),
    );
    if (!added.refusal) {
      list.justAdded.current = true;
      list.putAway();
    }
  }

  const handleKeyDown: KeyDown = (event) => {
    onKeyDown?.(event);
    // Escape in an input with its list closed would clear the value of the combobox, which
    // is every tag: it goes on to close the dialog.
    if (event.key === 'Escape' && !list.isOpen) {
      event.preventBaseUIHandler();
      return;
    }
    if (event.key !== 'Enter' || (list.isOpen && list.highlighted.current)) {
      return;
    }
    // With nothing typed, Enter is the form's.
    if (text.trim() !== '') {
      event.preventDefault();
      event.preventBaseUIHandler();
      addTyped();
    }
  };

  const handleBlur: InputProps['onBlur'] = (event) => {
    onBlur?.(event);
    if (text.trim() !== '') {
      addTyped();
    }
  };

  return {
    input: { onBlur: handleBlur, onKeyDown: handleKeyDown },
    onInputValueChange,
  };
}
