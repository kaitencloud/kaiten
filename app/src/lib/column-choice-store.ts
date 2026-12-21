import {
  createCollection,
  localStorageCollectionOptions,
} from '@tanstack/react-db';
import { z } from 'zod';
import { probeLocalStorage } from './local-storage';

/**
 * Which columns a person chose to show or hide on a table (`FilterTableLayout columnChooser`), kept in this browser
 * as the console keeps its other display choices (the side navigation, the theme,
 * the language, the AI pricing settings): a TanStack DB collection in
 * `localStorage`, under `kaiten:table-columns`, stored as
 * `{ "s:<id>": { versionKey, data } }` with one record per organization and
 * table, `<id>` being `<organization>:<table>` (each encoded).
 *
 * A record holds what the person chose explicitly, in both directions: the ids
 * they hid (`hidden`) and the ids they showed (`shown`). A column's visibility is
 * that choice if there is one, else the default of its column (`hiddenByDefault`
 * of its meta), so a column the table gains later takes its own default and an id
 * the table no longer has changes nothing. Reset removes the record.
 *
 * Storage is a convenience: a browser that refuses it (blocked, full, private mode)
 * or holds something unreadable gives the defaults and never breaks the table, and
 * the choice then holds for the page only: the collection is kept in memory when the
 * probe of the storage fails, and a write that fails afterwards (the storage fills
 * up) is held aside, for the page, as long as the page lives.
 */

export const TABLE_COLUMNS_STORAGE_KEY = 'kaiten:table-columns';

/**
 * The prefix of the keys the choice was kept under before it was a collection:
 * `kaiten:table-columns:<organization>:<table>`, holding `{ "hidden": [ids] }`.
 */
export const TABLE_COLUMNS_STORAGE_PREFIX = 'kaiten:table-columns';

const recordSchema = z.object({
  id: z.string().min(1),
  /** The ids the person hid. */
  hidden: z.array(z.string()),
  /** The ids the person showed: what they showed of the columns hidden by default, and what they showed again. */
  shown: z.array(z.string()),
});

export type ColumnChoiceRecord = z.infer<typeof recordSchema>;

/** What the person chose explicitly for one table. */
export type ColumnChoice = {
  hidden: readonly string[];
  shown: readonly string[];
};

export const NO_COLUMN_CHOICE: ColumnChoice = { hidden: [], shown: [] };

const segment = (value: string) => encodeURIComponent(value);

/** The id of the record of a table of an organization. */
export function columnChoiceId(organizationId: string, tableId: string) {
  return `${segment(organizationId)}:${segment(tableId)}`;
}

/** The key the choice of a table was kept under before the collection. */
export function legacyColumnChoiceKey(organizationId: string, tableId: string) {
  return `${TABLE_COLUMNS_STORAGE_PREFIX}:${columnChoiceId(organizationId, tableId)}`;
}

// Whether the collection runs on `localStorage` itself, and not on the memory that
// stands in for a storage the browser refuses.
let persistent = true;

function buildCollection() {
  const probed = probeLocalStorage(`${TABLE_COLUMNS_STORAGE_KEY}:probe`);
  persistent = probed.persistent;

  return createCollection(
    localStorageCollectionOptions({
      id: 'table-columns',
      storageKey: TABLE_COLUMNS_STORAGE_KEY,
      storage: probed.storage,
      storageEventApi: window,
      schema: recordSchema,
      getKey: (record) => record.id,
      // Never dropped from memory, and loaded when it is created: the first
      // render of a table reads it synchronously.
      gcTime: Number.POSITIVE_INFINITY,
      startSync: true,
    }),
  );
}

let collection: ReturnType<typeof buildCollection> | undefined;
// The legacy entries read already, so that each is read once.
const migrated = new Set<string>();

/**
 * The choices the storage refused to keep (it was blocked, or full when they were
 * written), by id: they hold for the page, over what the collection says, since the
 * collection drops a write that fails.
 */
const heldForPage = new Map<string, ColumnChoice>();
const heldListeners = new Set<() => void>();
let heldVersion = 0;

function holdForPage(id: string, choice: ColumnChoice | undefined) {
  if (choice) {
    heldForPage.set(id, choice);
  } else if (!heldForPage.delete(id)) {
    return;
  }
  heldVersion += 1;
  heldListeners.forEach((listener) => listener());
}

/** For a hook that follows the choices held for the page (`useSyncExternalStore`). */
export function subscribeHeldChoices(listener: () => void) {
  heldListeners.add(listener);

  return () => {
    heldListeners.delete(listener);
  };
}

/** Changes whenever a choice is held for the page, or let go. */
export const heldChoicesVersion = () => heldVersion;

/** The choice of a table that the storage refused to keep, if there is one. */
export const heldChoiceOf = (id: string): ColumnChoice | undefined =>
  heldForPage.get(id);

/**
 * Follows a write to the storage, which the collection makes after the call returns:
 * when it fails the collection rolls the choice back, and the choice is held for the
 * page instead. The rejection is handled here, so that it is nobody's unhandled one.
 */
function follow(
  persisted: Promise<unknown>,
  id: string,
  choice: ColumnChoice,
  onPersisted?: () => void,
) {
  persisted.then(
    () => {
      holdForPage(id, undefined);
      onPersisted?.();
    },
    () => holdForPage(id, choice),
  );
}

/** Created on first use, so that a module that only imports it reads no storage. */
export function columnChoiceCollection() {
  collection ??= buildCollection();

  return collection;
}

function parseLegacyHidden(raw: string | null): string[] {
  if (!raw) {
    return [];
  }
  try {
    const hidden = (JSON.parse(raw) as { hidden?: unknown } | null)?.hidden;

    return Array.isArray(hidden)
      ? [
          ...new Set(
            hidden.filter((id): id is string => typeof id === 'string'),
          ),
        ]
      : [];
  } catch {
    return [];
  }
}

/**
 * Carries the entry a table's choice was kept under before the collection into
 * its record, as explicit hides, and removes it. Read once per table: a person who
 * chose since keeps their choice, and an entry that cannot be read is dropped.
 */
export function migrateLegacyColumnChoice(
  organizationId: string,
  tableId: string,
) {
  const id = columnChoiceId(organizationId, tableId);
  if (migrated.has(id)) {
    return;
  }
  migrated.add(id);
  const legacyKey = legacyColumnChoiceKey(organizationId, tableId);
  try {
    const raw = window.localStorage.getItem(legacyKey);
    if (raw === null) {
      return;
    }
    const hidden = parseLegacyHidden(raw);
    const choices = columnChoiceCollection();
    const forget = () => {
      try {
        window.localStorage.removeItem(legacyKey);
      } catch {
        // A storage that refuses the removal keeps the entry, read again next time.
      }
    };
    if (hidden.length === 0 || choices.has(id)) {
      // Nothing to carry, or a choice made since: the entry is of no use any more, but
      // only where the record it yields to is really kept in the storage.
      if (hidden.length === 0 || persistent) {
        forget();
      }

      return;
    }
    const choice = { hidden, shown: [] };
    const { isPersisted } = choices.insert({ ...choice, id });
    // The entry goes once the record is really in `localStorage`: not while the
    // collection runs on memory, and not when the write fails.
    follow(isPersisted.promise, id, choice, () => {
      if (persistent) {
        forget();
      }
    });
  } catch {
    // A storage that refuses the read or the write leaves the entry where it is.
  }
}

export const choiceOf = (record: ColumnChoiceRecord): ColumnChoice => ({
  hidden: record.hidden,
  shown: record.shown,
});

/** The choice of a table, read now. */
export function readColumnChoice(id: string): ColumnChoice {
  const held = heldForPage.get(id);
  if (held) {
    return held;
  }
  const record = columnChoiceCollection().get(id);

  return record ? choiceOf(record) : NO_COLUMN_CHOICE;
}

/** Keeps the choice of a table; none removes the record, which is what Reset does. */
export function writeColumnChoice(id: string, choice: ColumnChoice) {
  const choices = columnChoiceCollection();
  const kept: ColumnChoice = {
    hidden: [...choice.hidden],
    shown: [...choice.shown],
  };
  try {
    if (kept.hidden.length === 0 && kept.shown.length === 0) {
      if (choices.has(id)) {
        follow(choices.delete(id).isPersisted.promise, id, kept);
      } else {
        holdForPage(id, undefined);
      }

      return;
    }
    const transaction = choices.has(id)
      ? choices.update(id, (draft) => {
          draft.hidden = [...kept.hidden];
          draft.shown = [...kept.shown];
        })
      : choices.insert({
          hidden: [...kept.hidden],
          id,
          shown: [...kept.shown],
        });
    follow(transaction.isPersisted.promise, id, kept);
  } catch {
    // A write the collection refuses to start keeps the previous choice: it is a
    // convenience, never a reason to break the table.
  }
}

/**
 * For `src/__tests__/setup.ts`: the collection is a module singleton and the setup
 * does not empty the storage between two tests.
 */
export function resetColumnVisibilityForTests() {
  // After the hooks of the test have unmounted what reads it: a collection cleaned up
  // under a live query says so on the console.
  const old = collection;
  collection = undefined;
  if (old) {
    setTimeout(() => void old.cleanup(), 0);
  }
  migrated.clear();
  heldForPage.clear();
  heldVersion += 1;
  persistent = true;
  try {
    window.localStorage.removeItem(TABLE_COLUMNS_STORAGE_KEY);
  } catch {
    // A test that blocked the storage has nothing to clear.
  }
}
