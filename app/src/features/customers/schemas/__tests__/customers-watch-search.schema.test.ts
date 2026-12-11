import { describe, expect, it } from 'vite-plus/test';
import {
  DEFAULT_WATCH_RANGE,
  readCustomersWatchSearch,
} from '../customers-watch-search.schema';

describe('readCustomersWatchSearch', () => {
  it('opens on 30 days and no level', () => {
    expect(readCustomersWatchSearch({})).toEqual({
      level: undefined,
      range: DEFAULT_WATCH_RANGE,
    });
    expect(DEFAULT_WATCH_RANGE).toBe('30d');
  });

  it.each(['act', 'look', 'calm'])('reads %s as a level', (level) => {
    expect(readCustomersWatchSearch({ level, range: '90d' })).toEqual({
      level,
      range: '90d',
    });
  });

  it('falls back to the default for a value it does not read, field by field', () => {
    expect(
      readCustomersWatchSearch({ level: 'urgent', range: '365d' }),
    ).toEqual({ level: undefined, range: '30d' });
  });
});
