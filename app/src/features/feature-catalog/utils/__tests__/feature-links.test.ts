import { describe, expect, it } from 'vite-plus/test';
import {
  buildFeatureEntitlementLink,
  buildFeatureFlagLink,
} from '../../../../../e2e/app/_support/fixtures';
import {
  isLiveLink,
  linkOffer,
  liveLinksFirst,
  organizationReadState,
} from '../feature-links';

const live = (slug: string, role: 'GATING' | null = null) =>
  buildFeatureFlagLink({ flag: { slug }, role });
const unlinked = (slug: string) =>
  buildFeatureFlagLink({
    ended: { as: 'UNLINKED', at: '2026-02-20T12:00:00.000Z' },
    flag: { slug },
    role: 'ROLLOUT',
  });
const deleted = (slug: string) =>
  buildFeatureFlagLink({
    ended: { as: 'DELETED', at: '2026-02-25T12:00:00.000Z' },
    flag: { id: null, slug },
    role: 'GATING',
  });

describe('the order of the links', () => {
  it('puts the live ones first and keeps the order the API gave within each kind', () => {
    const links = [
      unlinked('a'),
      live('b'),
      deleted('c'),
      live('d'),
      unlinked('e'),
    ];

    expect(liveLinksFirst(links).map((link) => link.flag.slug)).toEqual([
      'b',
      'd',
      'a',
      'c',
      'e',
    ]);
  });

  it('is the same for the links to entitlements, which have no role', () => {
    const links = [
      buildFeatureEntitlementLink({
        ended: { as: 'DELETED', at: '2026-02-25T12:00:00.000Z' },
        entitlement: { id: null, slug: 'gone' },
      }),
      buildFeatureEntitlementLink({ entitlement: { slug: 'seats' } }),
    ];

    expect(
      liveLinksFirst(links).map((link) => link.entitlement.slug),
    ).toEqual(['seats', 'gone']);
    expect(links.map(isLiveLink)).toEqual([false, true]);
  });
});

describe('where the read of what a link can be made to stands', () => {
  const read = {
    hasData: false,
    isError: false,
    mayRead: true,
    scopesPending: false,
  };

  it.each([
    ['answered', { ...read, hasData: true }, 'ready'],
    ['on its way', read, 'loading'],
    ['refused', { ...read, isError: true }, 'failed'],
    ['not allowed to the session', { ...read, mayRead: false }, 'needsScope'],
    [
      'not allowed, and cached from before',
      { ...read, hasData: true, mayRead: false },
      'needsScope',
    ],
    [
      'waiting for the token',
      { ...read, mayRead: false, scopesPending: true },
      'loading',
    ],
  ] as const)('is %s: %s', (_name, input, state) => {
    expect(organizationReadState(input)).toBe(state);
  });
});

describe('what a card offers for linking', () => {
  const base = {
    linkableCount: 2,
    linksReady: true,
    mayWrite: true,
    readState: 'ready',
  } as const;

  it.each([
    ['a writer with something left to link', base, 'available'],
    ['a session that may not write', { ...base, mayWrite: false }, 'none'],
    [
      'a writer that may not read what it would link',
      { ...base, readState: 'needsScope' },
      'needsScope',
    ],
    [
      'a writer whose read failed',
      { ...base, readState: 'failed' },
      'failed',
    ],
    ['a read on its way', { ...base, readState: 'loading' }, 'none'],
    ['links on their way', { ...base, linksReady: false }, 'none'],
    ['everything linked already', { ...base, linkableCount: 0 }, 'none'],
    [
      'a reader that may not read what it would link',
      { ...base, mayWrite: false, readState: 'needsScope' },
      'none',
    ],
  ] as const)('is %s: %s', (_name, input, offer) => {
    expect(linkOffer(input)).toBe(offer);
  });
});
