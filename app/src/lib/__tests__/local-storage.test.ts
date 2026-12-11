import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { createMemoryStorage, probeLocalStorage } from '../local-storage';

const PROBE = 'kaiten:test:probe';

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('probeLocalStorage', () => {
  it('gives window.localStorage itself, and leaves it empty', () => {
    const probed = probeLocalStorage(PROBE);

    expect(probed.persistent).toBe(true);
    expect(probed.storage).toBe(window.localStorage);
    expect(window.localStorage.getItem(PROBE)).toBeNull();
    expect(window.localStorage).toHaveLength(0);
  });

  it('falls back to memory when the browser refuses a write', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });

    const probed = probeLocalStorage(PROBE);

    expect(probed.persistent).toBe(false);
    expect(probed.storage).not.toBe(window.localStorage);
    probed.storage.setItem('key', 'value');
    expect(probed.storage.getItem('key')).toBe('value');
  });

  it('falls back to memory when the storage cannot even be reached', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });

    expect(probeLocalStorage(PROBE).persistent).toBe(false);
  });
});

describe('createMemoryStorage', () => {
  it('keeps what is written, answers null for the rest, and forgets what is removed', () => {
    const storage = createMemoryStorage();

    expect(storage.getItem('a')).toBeNull();
    storage.setItem('a', '1');
    expect(storage.getItem('a')).toBe('1');
    storage.removeItem('a');
    expect(storage.getItem('a')).toBeNull();
  });

  it('is its own storage each time', () => {
    const first = createMemoryStorage();
    const second = createMemoryStorage();

    first.setItem('a', '1');

    expect(second.getItem('a')).toBeNull();
  });
});
