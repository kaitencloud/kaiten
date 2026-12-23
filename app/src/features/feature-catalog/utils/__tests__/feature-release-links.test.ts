import { describe, expect, it } from 'vite-plus/test';
import { buildFeatureReleaseLink } from '../../../../../e2e/app/_support/fixtures';
import { linkableReleases, releaseLinkRows } from '../feature-release-links';

const V130 = { id: 'id-1-3-0', slug: 'release-1-3-0', version: 'v1.3.0' };
const V140 = { id: 'id-1-4-0', slug: 'release-1-4-0', version: 'v1.4.0' };
const V160 = { id: 'id-1-6-0', slug: 'release-1-6-0', version: 'v1.6.0' };

const live = (release: typeof V130) => buildFeatureReleaseLink({ release });
const ended = (
  release: { id: string | null; slug: string; version: string },
  as: 'DELETED' | 'UNLINKED' = 'UNLINKED',
) =>
  buildFeatureReleaseLink({
    ended: { as, at: '2026-03-14T12:00:00.000Z' },
    release,
  });

describe('releaseLinkRows', () => {
  it('puts the live links first, each kind in the order the API gave, and names a page while the Release exists', () => {
    const rows = releaseLinkRows([
      ended({ ...V130, id: null }, 'DELETED'),
      live(V160),
      ended(V130),
      live(V140),
    ]);

    expect(
      rows.map((row) => [row.link.release.version, row.live, row.pageSlug]),
    ).toEqual([
      ['v1.6.0', true, 'release-1-6-0'],
      ['v1.4.0', true, 'release-1-4-0'],
      ['v1.3.0', false, null],
      ['v1.3.0', false, 'release-1-3-0'],
    ]);
  });
});

describe('linkableReleases', () => {
  it('leaves out the Releases the Feature is live linked to, and keeps the order given', () => {
    expect(linkableReleases([V160, V130, V140], [live(V130)])).toEqual([
      V160,
      V140,
    ]);
  });

  it('offers again a Release whose link ended', () => {
    expect(linkableReleases([V140], [ended(V140)])).toEqual([V140]);
  });

  it('tells a linked Release by its id, not by a slug another Release can take', () => {
    // Deleted and declared again under the same slug: another Release, which is not linked.
    const declaredAgain = { ...V140, id: 'id-1-4-0-again' };

    expect(linkableReleases([declaredAgain], [live(V140)])).toEqual([
      declaredAgain,
    ]);
  });
});
