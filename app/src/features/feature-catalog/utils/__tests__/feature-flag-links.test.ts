import { describe, expect, it } from 'vite-plus/test';
import {
  buildFeatureFlag,
  buildFeatureFlagLink,
} from '../../../../../e2e/app/_support/fixtures';
import {
  betaStageOfFlag,
  flagChoiceLabel,
  flagLinkOffer,
  flagLinkRows,
  flagOfLink,
  linkableFlags,
  liveLinksFirst,
  NO_ROLE,
  roleBodyOf,
  roleOptionOf,
} from '../feature-flag-links';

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

describe('the role of a link', () => {
  it.each([
    ['GATING', { role: 'GATING' }],
    ['ROLLOUT', { role: 'ROLLOUT' }],
    ['AB_TEST', { role: 'AB_TEST' }],
    ['KILL_SWITCH', { role: 'KILL_SWITCH' }],
    [NO_ROLE, undefined],
    ['', undefined],
    ['not-a-role', undefined],
  ])('is sent for the choice %s as %j: none is no body', (option, body) => {
    expect(roleBodyOf(option)).toEqual(body);
  });

  it('is the choice "none" for a link that has no role', () => {
    expect(roleOptionOf(null)).toBe(NO_ROLE);
    expect(roleOptionOf('AB_TEST')).toBe('AB_TEST');
  });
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
});

describe('the flag a link names', () => {
  const flags = [
    buildFeatureFlag({ slug: 'renamed' }),
    buildFeatureFlag({ id: 'other', slug: 'legacy-importer' }),
  ];

  it('is found by its id, which a rename does not change', () => {
    const link = buildFeatureFlagLink({ flag: { id: 'feature-flag-renamed', slug: 'old-name' } });

    expect(flagOfLink(link, flags)?.slug).toBe('renamed');
  });

  it('is none once the API says it is gone, whatever flag has its slug now', () => {
    expect(flagOfLink(deleted('legacy-importer'), flags)).toBeUndefined();
  });

  it('is none while the flags are not read', () => {
    expect(flagOfLink(live('renamed'), undefined)).toBeUndefined();
  });
});

describe('the beta stage of a flag', () => {
  it.each([
    [{ stage: 'private_beta' }, 'private_beta'],
    [{ stage: 'open_beta' }, 'open_beta'],
    [{ stage: 'limited_preview' }, 'limited_preview'],
    [{ stage: '' }, null],
    [{ stage: 3 }, null],
    [{}, null],
  ])('reads %j as %j', (metadata, stage) => {
    expect(betaStageOfFlag(buildFeatureFlag({ metadata, slug: 'f' }))).toBe(
      stage,
    );
  });

  it('is none for a flag that is not there', () => {
    expect(betaStageOfFlag(undefined)).toBeNull();
  });
});

describe('the rows of the card', () => {
  const flags = [
    buildFeatureFlag({ metadata: { stage: 'public_beta' }, slug: 'rolling' }),
    buildFeatureFlag({ slug: 'plain' }),
    buildFeatureFlag({ metadata: { stage: 'private_beta' }, slug: 'unlinked-flag' }),
  ];

  it('give a live link the beta stage and the page of its flag', () => {
    const [rolling, plain] = flagLinkRows([live('rolling'), live('plain')], flags);

    expect(rolling).toMatchObject({
      betaStage: 'public_beta',
      live: true,
      pageSlug: 'rolling',
    });
    expect(plain).toMatchObject({ betaStage: null, live: true, pageSlug: 'plain' });
  });

  it('have no beta stage when the flags are not read, and still a page for a flag that is there', () => {
    const [row] = flagLinkRows([live('rolling')], undefined);

    expect(row).toMatchObject({ betaStage: null, flag: undefined, pageSlug: 'rolling' });
  });

  it('give an ended link whose flag exists its flag, and one whose flag was deleted no page and no stage', () => {
    const rows = flagLinkRows(
      [
        buildFeatureFlagLink({
          ended: { as: 'UNLINKED', at: '2026-02-20T12:00:00.000Z' },
          flag: { slug: 'unlinked-flag' },
        }),
        deleted('gone'),
      ],
      flags,
    );

    expect(rows[0]).toMatchObject({ betaStage: 'private_beta', live: false, pageSlug: 'unlinked-flag' });
    expect(rows[1]).toMatchObject({ betaStage: null, flag: undefined, live: false, pageSlug: null });
  });

  it('come out live first', () => {
    const rows = flagLinkRows([unlinked('a'), live('b')], flags);

    expect(rows.map((row) => row.live)).toEqual([true, false]);
  });
});

describe('the flags a link can be made to', () => {
  const flags = [
    buildFeatureFlag({ slug: 'a' }),
    buildFeatureFlag({ slug: 'b' }),
    buildFeatureFlag({ slug: 'c' }),
    { ...buildFeatureFlag({ slug: 'no-slug' }), slug: undefined },
  ];

  it('leave out the flags the Feature is live linked to, and the one with no slug', () => {
    expect(
      linkableFlags(flags, [live('a')]).map((flag) => flag.slug),
    ).toEqual(['b', 'c']);
  });

  it('offer again a flag whose link ended, whether it was unlinked or deleted', () => {
    expect(
      linkableFlags(flags, [unlinked('a'), deleted('b')]).map((flag) => flag.slug),
    ).toEqual(['a', 'b', 'c']);
  });

  it('are none when every flag is linked', () => {
    expect(linkableFlags(flags.slice(0, 2), [live('a'), live('b')])).toEqual([]);
  });

  it('are named by their name and their slug, or the slug once when they are the same', () => {
    const [named] = linkableFlags([buildFeatureFlag({ name: 'Rolling', slug: 'rolling' })], []);
    const [bare] = linkableFlags([buildFeatureFlag({ slug: 'bare' })], []);

    expect(flagChoiceLabel(named!)).toBe('Rolling (rolling)');
    expect(flagChoiceLabel(bare!)).toBe('bare');
  });
});

describe('what the card offers for linking', () => {
  const base = {
    flagsState: 'ready',
    linkableCount: 2,
    linksReady: true,
    mayWrite: true,
  } as const;

  it.each([
    ['a writer with a flag left to link', base, 'available'],
    ['a session that may not write', { ...base, mayWrite: false }, 'none'],
    ['a writer that may not read flags', { ...base, flagsState: 'needsScope' }, 'needsScope'],
    ['a writer whose flags could not be read', { ...base, flagsState: 'failed' }, 'failed'],
    ['flags on their way', { ...base, flagsState: 'loading' }, 'none'],
    ['links on their way', { ...base, linksReady: false }, 'none'],
    ['every flag linked already', { ...base, linkableCount: 0 }, 'none'],
    ['a reader that may not read flags', { ...base, flagsState: 'needsScope', mayWrite: false }, 'none'],
  ] as const)('is %s: %s', (_name, input, offer) => {
    expect(flagLinkOffer(input)).toBe(offer);
  });
});
