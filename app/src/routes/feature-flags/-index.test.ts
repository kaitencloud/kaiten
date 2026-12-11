import { describe, expect, it, vi } from 'vite-plus/test';
import { Route } from './index';

vi.mock('@/features/feature-flags', () => ({
  FeatureFlagsPageContent: () => null,
  featureFlagsQueryOptions: {},
}));

function parseSearch(search: Record<string, unknown>) {
  const validate = Route.options.validateSearch;
  if (typeof validate !== 'function') throw new Error('Missing search validator');
  return validate(search);
}

describe('the feature flags route search schema', () => {
  it.each(['running', 'scheduled', 'complete'])('preserves the valid calendar state %s', (state) => {
    expect(parseSearch({ view: 'calendar', state })).toEqual({ view: 'calendar', state });
  });
  it.each(['upcoming', '', 'unknown', 1, null, ['running']])('falls back to no filter for invalid state %j', (state) => {
    expect(parseSearch({ view: 'calendar', state })).toEqual({ view: 'calendar', state: undefined });
  });
  it('accepts a calendar without a state filter', () => {
    expect(parseSearch({ view: 'calendar' })).toEqual({ view: 'calendar' });
  });
  it.each(['table', 'list'])('strips the calendar state from the %s view', (view) => {
    expect(parseSearch({ view, state: 'running' })).toEqual({ view });
    expect(parseSearch({ view, state: 'upcoming' })).toEqual({ view });
  });
});
