import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
  getCustomerDetailPath,
  getCustomerDetailTarget,
  isShadowedCustomerSlug,
  SHADOWED_CUSTOMER_SLUGS,
} from '../customer-path';

// The route tree of the Community console, as TanStack Router writes it from
// src/routes: the Cloud console's own routes are not read. Only `fullPath` is matched,
// since a route id also keeps names that no address has, such as that of a group.
const routeTree = readFileSync(
  resolve(__dirname, '../../../../routeTree.gen.ts'),
  'utf8',
);

/** The static segments right below /customers, each of which shadows a slug. */
const staticSegments = [
  ...new Set(
    Array.from(
      routeTree.matchAll(/fullPath: '\/customers\/([^/'$]+)\/?'/g),
      (match) => match[1]!,
    ),
  ),
].sort();

/**
 * Whether a route below the segment takes `<segment>/overview` from the customer: one with a
 * param, optional or not, or `overview` itself.
 */
const takesOverview = (segment: string) =>
  new RegExp(
    `fullPath: '/customers/${segment}/(\\$|\\{-\\$|overview['/])`,
  ).test(routeTree);

describe('the slugs a static route of /customers shadows', () => {
  it('are the static segments the routes declare right below /customers', () => {
    expect(
      staticSegments,
      'a static route under /customers takes the address of the customer with that slug: declare its segment as reserved in SHADOWED_CUSTOMER_SLUGS (utils/customer-path.ts), or remove the slug of a route that is gone',
    ).toEqual([...SHADOWED_CUSTOMER_SLUGS].sort());
    expect(isShadowedCustomerSlug('checkout-sessions')).toBe(true);
    expect(isShadowedCustomerSlug('acme-corp')).toBe(false);
    expect(isShadowedCustomerSlug('checkout-sessions-ltd')).toBe(false);
  });

  it.each(staticSegments)(
    'gives %s a page under /overview unless its static route takes that address',
    (segment) => {
      expect(
        getCustomerDetailTarget(segment).to,
        'list the segment in OVERVIEW_SLUGS (utils/customer-path.ts) when no route below it takes `overview`, and leave it out when one does',
      ).toBe(
        takesOverview(segment)
          ? '/customers/$customerSlug'
          : '/customers/$customerSlug/overview',
      );
    },
  );
});

describe('getCustomerDetailTarget', () => {
  it('leads to /customers/<slug> for a customer like any other', () => {
    expect(getCustomerDetailTarget('acme-corp')).toEqual({
      params: { customerSlug: 'acme-corp' },
      to: '/customers/$customerSlug',
    });
  });

  it.each(['checkout-sessions', 'new'])(
    'leads to the page of %s under /overview, which its own address is not',
    (slug) => {
      expect(getCustomerDetailTarget(slug)).toEqual({
        params: { customerSlug: slug },
        to: '/customers/$customerSlug/overview',
      });
    },
  );

  it('has no address under /overview for instances, whose static route takes a segment of its own', () => {
    expect(getCustomerDetailTarget('instances').to).toBe(
      '/customers/$customerSlug',
    );
  });
});

describe('getCustomerDetailPath', () => {
  it('is the address getCustomerDetailTarget leads to, written out', () => {
    expect(getCustomerDetailPath('acme-corp')).toBe('/customers/acme-corp');
    expect(getCustomerDetailPath('checkout-sessions')).toBe(
      '/customers/checkout-sessions/overview',
    );
    expect(getCustomerDetailPath('new')).toBe('/customers/new/overview');
    expect(getCustomerDetailPath('instances')).toBe('/customers/instances');
  });

  it('writes a slug as it goes in an address', () => {
    expect(getCustomerDetailPath('acme corp/eu')).toBe(
      '/customers/acme%20corp%2Feu',
    );
  });
});
