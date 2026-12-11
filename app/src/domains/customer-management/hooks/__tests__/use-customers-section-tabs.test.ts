import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vite-plus/test';
import { useCustomersSectionTabs } from '../use-customers-section-tabs';

const tabsWith = (checkoutsOffered: boolean) =>
  renderHook(() => useCustomersSectionTabs({ checkoutsOffered })).result
    .current;

describe('useCustomersSectionTabs', () => {
  it('lists the customers, the instances and the customers to watch, with the checkouts before the last where they are offered', () => {
    const tabs = tabsWith(true);

    expect(tabs.map(({ id }) => id)).toEqual([
      'customers',
      'instances',
      'checkout-sessions',
      'watch',
    ]);
    expect(tabs.map(({ to }) => to)).toEqual([
      '/customers',
      '/customers/instances',
      '/customers/checkout-sessions',
      '/customers/watch',
    ]);
  });

  it('lists no checkouts where they are not offered', () => {
    expect(tabsWith(false).map(({ id }) => id)).toEqual([
      'customers',
      'instances',
      'watch',
    ]);
  });
});
