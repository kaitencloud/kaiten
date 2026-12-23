import { describe, expect, it } from 'vite-plus/test';
import { linkedObjectOf } from '../logic/linked-object';

describe('linkedObjectOf', () => {
  it.each([
    [{ flag: 'checkout-gate' }, { kind: 'flag', slug: 'checkout-gate' }],
    [{ entitlement: 'seats' }, { kind: 'entitlement', slug: 'seats' }],
    [{ release: 'release-1-4-0' }, { kind: 'release', slug: 'release-1-4-0' }],
  ] as const)('reads %j as its own kind of object', (filter, expected) => {
    expect(linkedObjectOf(filter)).toEqual(expected);
  });
});
