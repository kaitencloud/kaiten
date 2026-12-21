/** The part of `Storage` a TanStack DB collection over `localStorage` needs. */
export type LocalStorageApi = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem'
>;

export type ProbedLocalStorage = {
  storage: LocalStorageApi;
  /** False when the browser refuses to store: what is kept then lives in memory, for the page only. */
  persistent: boolean;
};

export function createMemoryStorage(): LocalStorageApi {
  const items = new Map<string, string>();

  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, String(value));
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
}

/**
 * The storage a collection of browser-side choices is given: `window.localStorage`
 * itself when a write to it works, a memory storage otherwise. The probe writes
 * `probeKey` and removes it, so it leaves the storage empty; a blocked storage
 * (a `SecurityError` on access) or a full one (`QuotaExceededError`) falls back to
 * memory, and the choice holds for the page only.
 *
 * A collection must be given `window.localStorage` itself, not a stand-in: its
 * listener of the `storage` event compares the event's `storageArea` with the
 * storage it was given, which is how the tabs of a browser follow each other.
 */
export function probeLocalStorage(probeKey: string): ProbedLocalStorage {
  try {
    const { localStorage } = window;
    localStorage.setItem(probeKey, '1');
    localStorage.removeItem(probeKey);

    return { persistent: true, storage: localStorage };
  } catch {
    return { persistent: false, storage: createMemoryStorage() };
  }
}
