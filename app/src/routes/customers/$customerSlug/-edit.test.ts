import { describe, expect, it } from 'vite-plus/test';
import { buildCustomerDetailEditRedirect } from './edit';

describe('buildCustomerDetailEditRedirect', () => {
  it('leads an old edit link to the customer page, where its fields are edited', () => {
    const redirectOptions = buildCustomerDetailEditRedirect('acme');

    expect(redirectOptions.to).toBe('/customers/$customerSlug');
    expect(redirectOptions.params).toEqual({ customerSlug: 'acme' });
    expect(redirectOptions.replace).toBe(true);
    expect(redirectOptions).not.toHaveProperty('search');
  });

  it('leads a customer whose slug is a static route of /customers to its page under /overview', () => {
    const redirectOptions = buildCustomerDetailEditRedirect('checkout-sessions');

    expect(redirectOptions.to).toBe('/customers/$customerSlug/overview');
    expect(redirectOptions.params).toEqual({ customerSlug: 'checkout-sessions' });
  });
});
