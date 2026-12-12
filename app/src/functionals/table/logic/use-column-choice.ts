import { useLiveQuery } from '@tanstack/react-db';
import { useMemo, useSyncExternalStore } from 'react';
import {
  type ColumnChoice,
  choiceOf,
  columnChoiceCollection,
  heldChoiceOf,
  heldChoicesVersion,
  NO_COLUMN_CHOICE,
  subscribeHeldChoices,
} from '@/lib/column-choice-store';

/**
 * The choice of a table, followed live: in this tab, and in another through the
 * `storage` event. A choice the storage refused to keep holds for the page, over
 * what the collection says.
 */
export function useColumnChoice(id: string): ColumnChoice {
  const { data } = useLiveQuery((query) =>
    query.from({ choices: columnChoiceCollection() }),
  );
  useSyncExternalStore(subscribeHeldChoices, heldChoicesVersion);
  const held = heldChoiceOf(id);

  const record = data?.find((candidate) => candidate.id === id);

  return useMemo(
    () => held ?? (record ? choiceOf(record) : NO_COLUMN_CHOICE),
    [held, record],
  );
}
