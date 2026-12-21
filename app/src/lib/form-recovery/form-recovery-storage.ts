import {
  createMemoryStorage,
  type LocalStorageApi,
  probeLocalStorage,
} from '../local-storage';

export { createMemoryStorage };

/** The part of `Storage` the collection needs. */
export type FormRecoveryStorageApi = LocalStorageApi;

export type FormRecoveryStorage = {
  storage: FormRecoveryStorageApi;
  /** False when the browser refuses to store: the feature is then inert. */
  persistent: boolean;
};

const PROBE_KEY = 'kaiten:form-recovery:probe';

/**
 * Tries a write on `window.localStorage`, then removes it. The probe leaves
 * the storage empty. A blocked storage (a `SecurityError` on access) or a full
 * one falls back to memory, with `persistent: false`.
 *
 * The collection must be given `window.localStorage` itself, not a stand-in:
 * its listener of the `storage` event compares the event's `storageArea` with
 * the storage it was given.
 */
export function probeFormRecoveryStorage(): FormRecoveryStorage {
  return probeLocalStorage(PROBE_KEY);
}
