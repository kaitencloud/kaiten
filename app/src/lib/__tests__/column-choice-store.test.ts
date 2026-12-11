import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  columnChoiceId,
  legacyColumnChoiceKey,
  migrateLegacyColumnChoice,
  NO_COLUMN_CHOICE,
  readColumnChoice,
  TABLE_COLUMNS_STORAGE_KEY,
  writeColumnChoice,
} from '../column-choice-store';

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const stored = () =>
  JSON.parse(window.localStorage.getItem(TABLE_COLUMNS_STORAGE_KEY) ?? '{}') as Record<
    string,
    { data: unknown }
  >;

describe('the id of a record', () => {
  it('is the organization and the table, each encoded, so that no two pairs share one', () => {
    expect(columnChoiceId('org_a', 'zones')).toBe('org_a:zones');
    expect(columnChoiceId('a:b', 'c')).not.toBe(columnChoiceId('a', 'b:c'));
    expect(columnChoiceId('', 'zones')).toBe(':zones');
  });

  it('is the end of the key a choice was kept under before the collection', () => {
    expect(legacyColumnChoiceKey('org_a', 'zones')).toBe(
      'kaiten:table-columns:org_a:zones',
    );
  });
});

describe('the choice of a table', () => {
  it('is nothing until the person chooses', () => {
    expect(readColumnChoice('org_a:zones')).toEqual(NO_COLUMN_CHOICE);
    expect(window.localStorage.getItem(TABLE_COLUMNS_STORAGE_KEY)).toBeNull();
  });

  it('keeps the ids hidden and shown, one record per table, under the key of the collection', () => {
    writeColumnChoice('org_a:zones', { hidden: ['region'], shown: ['tier'] });
    writeColumnChoice('org_a:users', { hidden: [], shown: ['email'] });

    expect(readColumnChoice('org_a:zones')).toEqual({
      hidden: ['region'],
      shown: ['tier'],
    });
    expect(Object.fromEntries(Object.entries(stored()).map(([key, { data }]) => [key, data]))).toEqual({
      's:org_a:users': { hidden: [], id: 'org_a:users', shown: ['email'] },
      's:org_a:zones': { hidden: ['region'], id: 'org_a:zones', shown: ['tier'] },
    });
  });

  it('replaces a choice, and removes the record when nothing is chosen any more', () => {
    writeColumnChoice('org_a:zones', { hidden: ['region'], shown: [] });
    writeColumnChoice('org_a:zones', { hidden: [], shown: ['tier'] });
    expect(readColumnChoice('org_a:zones').shown).toEqual(['tier']);
    expect(readColumnChoice('org_a:zones').hidden).toEqual([]);

    writeColumnChoice('org_a:zones', { hidden: [], shown: [] });

    expect(readColumnChoice('org_a:zones')).toEqual(NO_COLUMN_CHOICE);
    expect(stored()).toEqual({});
  });

  it('keeps organizations apart', () => {
    writeColumnChoice(columnChoiceId('org_a', 'zones'), { hidden: ['region'], shown: [] });

    expect(readColumnChoice(columnChoiceId('org_b', 'zones'))).toEqual(NO_COLUMN_CHOICE);
  });
});

describe('migrateLegacyColumnChoice', () => {
  const key = legacyColumnChoiceKey('org_a', 'zones');

  it('carries the hides of the entry into the record and removes the entry, once the record is kept', async () => {
    window.localStorage.setItem(key, JSON.stringify({ hidden: ['region', 'region', 'tier', 4] }));

    migrateLegacyColumnChoice('org_a', 'zones');
    // The choice applies at once; the entry goes when the storage has the record.
    expect(readColumnChoice('org_a:zones').hidden).toEqual(['region', 'tier']);
    await settle();

    expect(readColumnChoice('org_a:zones')).toMatchObject({ hidden: ['region', 'tier'], shown: [] });
    expect(window.localStorage.getItem(key)).toBeNull();
  });

  it('reads an entry once', () => {
    window.localStorage.setItem(key, JSON.stringify({ hidden: ['region'] }));
    migrateLegacyColumnChoice('org_a', 'zones');
    writeColumnChoice('org_a:zones', { hidden: [], shown: [] });

    window.localStorage.setItem(key, JSON.stringify({ hidden: ['tier'] }));
    migrateLegacyColumnChoice('org_a', 'zones');

    expect(readColumnChoice('org_a:zones')).toEqual(NO_COLUMN_CHOICE);
  });

  it('never overwrites a choice made already', () => {
    writeColumnChoice('org_a:zones', { hidden: [], shown: ['tier'] });
    window.localStorage.setItem(key, JSON.stringify({ hidden: ['region'] }));

    migrateLegacyColumnChoice('org_a', 'zones');

    expect(readColumnChoice('org_a:zones').shown).toEqual(['tier']);
    expect(readColumnChoice('org_a:zones').hidden).toEqual([]);
    expect(window.localStorage.getItem(key)).toBeNull();
  });

  it.each(['{not json', '[]', '{"hidden":"region"}', 'null'])(
    'drops an entry that holds nothing usable (%s) and chooses nothing',
    (raw) => {
      window.localStorage.setItem(key, raw);

      migrateLegacyColumnChoice('org_a', 'zones');

      expect(readColumnChoice('org_a:zones')).toEqual(NO_COLUMN_CHOICE);
      expect(window.localStorage.getItem(key)).toBeNull();
    },
  );

  it('does nothing without an entry', () => {
    migrateLegacyColumnChoice('org_a', 'zones');

    expect(stored()).toEqual({});
  });
});

/** A `setItem` that refuses the keys `refused` says, and writes the others. */
function refuseWrites(refused: (key: string) => boolean) {
  const write = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
    this: Storage,
    key: string,
    value: string,
  ) {
    if (refused(key)) {
      throw new DOMException('full', 'QuotaExceededError');
    }
    write.call(this, key, value);
  });
  // The library says so on the console when a write fails.
  vi.spyOn(console, 'error').mockImplementation(() => {});
}

describe('a storage that refuses the write', () => {
  const key = legacyColumnChoiceKey('org_a', 'zones');
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);

  afterEach(() => {
    vi.restoreAllMocks();
    process.off('unhandledRejection', onUnhandled);
    unhandled.length = 0;
  });

  it('keeps the old entry while the record is only in memory, because the browser refused the storage from the start', async () => {
    window.localStorage.setItem(key, JSON.stringify({ hidden: ['region'] }));
    refuseWrites(() => true);

    migrateLegacyColumnChoice('org_a', 'zones');
    await settle();

    // The choice applies for the page; the entry is the only copy that lasts.
    expect(readColumnChoice('org_a:zones').hidden).toEqual(['region']);
    expect(window.localStorage.getItem(key)).not.toBeNull();
  });

  it('keeps the old entry when the write of the record fails, holds the choice for the page, and leaves no unhandled rejection', async () => {
    window.localStorage.setItem(key, JSON.stringify({ hidden: ['region'] }));
    process.on('unhandledRejection', onUnhandled);
    refuseWrites((written) => written === TABLE_COLUMNS_STORAGE_KEY);

    migrateLegacyColumnChoice('org_a', 'zones');
    await settle();

    expect(window.localStorage.getItem(key)).not.toBeNull();
    expect(window.localStorage.getItem(TABLE_COLUMNS_STORAGE_KEY)).toBeNull();
    expect(readColumnChoice('org_a:zones').hidden).toEqual(['region']);
    expect(unhandled).toEqual([]);
  });

  it('removes the old entry once the record is really in local storage', async () => {
    window.localStorage.setItem(key, JSON.stringify({ hidden: ['region'] }));

    migrateLegacyColumnChoice('org_a', 'zones');
    await settle();

    expect(window.localStorage.getItem(key)).toBeNull();
    expect(stored()['s:org_a:zones']).toBeDefined();
  });

  it('holds a choice for the page when its write fails, and lets it go when a later one is kept', async () => {
    process.on('unhandledRejection', onUnhandled);
    refuseWrites((written) => written === TABLE_COLUMNS_STORAGE_KEY);

    writeColumnChoice('org_a:zones', { hidden: ['region'], shown: [] });
    await settle();
    expect(readColumnChoice('org_a:zones').hidden).toEqual(['region']);
    writeColumnChoice('org_a:zones', { hidden: ['tier'], shown: [] });
    await settle();
    expect(readColumnChoice('org_a:zones').hidden).toEqual(['tier']);
    expect(stored()).toEqual({});

    vi.restoreAllMocks();
    writeColumnChoice('org_a:zones', { hidden: ['owner'], shown: [] });
    await settle();
    expect(readColumnChoice('org_a:zones').hidden).toEqual(['owner']);
    expect(stored()['s:org_a:zones']).toBeDefined();
    expect(unhandled).toEqual([]);
  });
});
