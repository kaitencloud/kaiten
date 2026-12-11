import { describe, expect, it } from 'vite-plus/test';
import { readFeatureFlagsSearch } from '../feature-flags-search.schema';

describe('feature flag search addresses', () => {
  it('defaults to the table, thirty days and no signal', () => {
    expect(readFeatureFlagsSearch({})).toEqual({ view: 'table', range: '30d' });
  });
  it.each(['bogus', null, 14, ['list'], {}])('falls back for an invalid view %j without losing valid fields', (view) => {
    expect(readFeatureFlagsSearch({ view, range: '7d', signal: 'cleanup' })).toEqual({ view: 'table', range: '7d', signal: 'cleanup' });
  });
  it.each(['14d', null, 90, ['7d'], {}])('falls back for an invalid range %j without losing valid fields', (range) => {
    expect(readFeatureFlagsSearch({ view: 'list', range, signal: 'disabled' })).toEqual({ view: 'list', range: '30d', signal: 'disabled' });
  });
  it.each(['bogus', null, 0, ['cleanup'], {}])('drops an invalid signal %j without losing valid fields', (signal) => {
    expect(readFeatureFlagsSearch({ view: 'list', range: '90d', signal })).toEqual({ view: 'list', range: '90d', signal: undefined });
  });
  it('keeps only the temporal filter on the calendar', () => {
    expect(readFeatureFlagsSearch({ view: 'calendar', range: '90d', signal: 'cleanup', state: 'running' })).toEqual({ view: 'calendar', state: 'running' });
  });
  it.each(['table', 'list'])('keeps list filters and strips calendar state on %s', (view) => {
    expect(readFeatureFlagsSearch({ view, range: '7d', signal: 'disabled', state: 'scheduled' })).toEqual({ view, range: '7d', signal: 'disabled' });
  });
  it.each(['upcoming', '', null, 1, ['running'], {}])('drops invalid calendar state %j', (state) => {
    expect(readFeatureFlagsSearch({ view: 'calendar', state })).toEqual({ view: 'calendar' });
  });
  it('recovers a stale mixed address', () => {
    expect(readFeatureFlagsSearch({ signal: 'bogus', range: '14d', view: 'retired' })).toEqual({ view: 'table', range: '30d', signal: undefined });
  });
});
