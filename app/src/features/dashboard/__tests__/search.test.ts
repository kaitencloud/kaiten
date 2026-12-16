import { describe, expect, it } from 'vite-plus/test';
import {
  dashboardSearchSchema,
  DEFAULT_DASHBOARD_RANGE,
  DEFAULT_DASHBOARD_VIEW,
  readDashboardSearch,
  toDashboardSearch,
} from '../search';

describe('readDashboardSearch', () => {
  it('opens on the defaults for a link with no search', () => {
    expect(readDashboardSearch({})).toEqual({
      range: DEFAULT_DASHBOARD_RANGE,
      view: DEFAULT_DASHBOARD_VIEW,
    });
    expect(DEFAULT_DASHBOARD_RANGE).toBe('30d');
    expect(DEFAULT_DASHBOARD_VIEW).toBe('customers');
  });

  it.each(['7d', '30d', '90d'])('keeps the range %s', (range) => {
    expect(readDashboardSearch({ range }).range).toBe(range);
  });

  it.each(['customers', 'offer', 'integration', 'billing'])('keeps the view %s', (view) => {
    expect(readDashboardSearch({ view }).view).toBe(view);
  });

  it.each([
    ['an unknown range', { range: '365d' }],
    ['a range in the wrong case', { range: '7D' }],
    ['a range that is a number', { range: 7 }],
    ['a range that is null', { range: null }],
  ])('falls back to the default range for %s', (_label, search) => {
    expect(readDashboardSearch(search).range).toBe('30d');
  });

  it.each([
    ['an unknown view', { view: 'invoices' }],
    ['a view that is a list', { view: ['integration'] }],
    ['a view that is null', { view: null }],
  ])('falls back to the default view for %s', (_label, search) => {
    expect(readDashboardSearch(search).view).toBe('customers');
  });

  it('forgives one value without losing the other', () => {
    expect(readDashboardSearch({ range: 'nope', view: 'integration' })).toEqual({
      range: '30d',
      view: 'integration',
    });
    expect(readDashboardSearch({ range: '90d', view: 'nope' })).toEqual({
      range: '90d',
      view: 'customers',
    });
  });

  it('drops what the page does not read', () => {
    expect(readDashboardSearch({ range: '7d', page: 2 })).toEqual({
      range: '7d',
      view: 'customers',
    });
  });

  it('is the schema the route validates its search with', () => {
    expect(dashboardSearchSchema.parse({ view: 'integration' })).toEqual(
      readDashboardSearch({ view: 'integration' }),
    );
  });
});

describe('toDashboardSearch', () => {
  it('leaves out the defaults, so the address stays /dashboard', () => {
    expect(toDashboardSearch({ range: '30d', view: 'customers' })).toEqual({});
  });

  it('writes a range that is not the default', () => {
    expect(toDashboardSearch({ range: '7d', view: 'customers' })).toEqual({
      range: '7d',
    });
  });

  it('writes a view that is not the default', () => {
    expect(toDashboardSearch({ range: '30d', view: 'integration' })).toEqual({
      view: 'integration',
    });
  });

  it('writes both when neither is the default', () => {
    expect(toDashboardSearch({ range: '90d', view: 'integration' })).toEqual({
      range: '90d',
      view: 'integration',
    });
  });

  it('is read back as the search it came from', () => {
    const search = { range: '90d', view: 'integration' } as const;

    expect(readDashboardSearch(toDashboardSearch(search))).toEqual(search);
    expect(readDashboardSearch(toDashboardSearch(readDashboardSearch({})))).toEqual(
      readDashboardSearch({}),
    );
  });
});
