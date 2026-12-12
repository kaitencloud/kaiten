import { describe, expect, it } from 'vite-plus/test';
import {
  DEFAULT_CUSTOMERS_SEARCH,
  normalizeCustomersSearch,
  readCustomersSearch,
} from '../customers-search.schema';

describe('readCustomersSearch', () => {
  it('opens on the table, with the 30 days and no level', () => {
    expect(readCustomersSearch({})).toEqual(DEFAULT_CUSTOMERS_SEARCH);
    expect(DEFAULT_CUSTOMERS_SEARCH).toEqual({
      level: undefined,
      range: '30d',
      view: 'table',
    });
  });

  it('reads the view, and the watch view\'s period and level beside it', () => {
    expect(
      readCustomersSearch({ level: 'act', range: '90d', view: 'watch' }),
    ).toEqual({ level: 'act', range: '90d', view: 'watch' });
  });

  it('falls back to the default for a value it does not read, field by field', () => {
    expect(
      readCustomersSearch({ level: 'urgent', range: '365d', view: 'grid' }),
    ).toEqual(DEFAULT_CUSTOMERS_SEARCH);
  });
});

describe('normalizeCustomersSearch', () => {
  it('leaves the table out of the address, and the period and the level, which are not its own', () => {
    expect(
      normalizeCustomersSearch({ level: 'act', range: '90d', view: 'table' }),
    ).toEqual({});
    expect(normalizeCustomersSearch({ range: '30d' })).toEqual({});
    expect(normalizeCustomersSearch({ level: 'look', range: '7d' })).toEqual({});
  });

  it('keeps the watch view, its level and a period that is not the default', () => {
    expect(
      normalizeCustomersSearch({ level: 'act', range: '90d', view: 'watch' }),
    ).toEqual({ level: 'act', range: '90d', view: 'watch' });
  });

  it('leaves the default period out of the watch view, and an empty level', () => {
    expect(
      normalizeCustomersSearch({ level: undefined, range: '30d', view: 'watch' }),
    ).toEqual({ view: 'watch' });
  });

  it('keeps what it does not know, whatever the view', () => {
    expect(
      normalizeCustomersSearch({ kept: 1, view: 'table' } as never),
    ).toEqual({ kept: 1 });
  });
});
