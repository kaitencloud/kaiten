import { describe, expect, it } from 'vite-plus/test';
import {
  DEFAULT_INSTANCES_RANGE,
  readInstancesSearch,
} from '../instances-search.schema';

describe('readInstancesSearch', () => {
  it('opens on 30 days and no count', () => {
    expect(readInstancesSearch({})).toEqual({
      range: DEFAULT_INSTANCES_RANGE,
      signal: undefined,
    });
    expect(DEFAULT_INSTANCES_RANGE).toBe('30d');
  });

  it('reads the period and the count of a link', () => {
    expect(readInstancesSearch({ range: '7d', signal: 'atLimit' })).toEqual({
      range: '7d',
      signal: 'atLimit',
    });
  });

  it.each(['expired', 'soon', 'trial', 'pastDue', 'atLimit', 'watch', 'silent'])(
    'reads %s as a count',
    (signal) => {
      expect(readInstancesSearch({ signal }).signal).toBe(signal);
    },
  );

  it('falls back to the default for a value it does not read, field by field', () => {
    expect(readInstancesSearch({ range: '365d', signal: 'healthy' })).toEqual({
      range: '30d',
      signal: undefined,
    });
    expect(readInstancesSearch({ range: '90d', signal: 42 })).toEqual({
      range: '90d',
      signal: undefined,
    });
  });
});
