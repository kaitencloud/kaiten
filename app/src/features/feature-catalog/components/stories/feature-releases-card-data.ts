import { HttpResponse } from 'msw';
import type { FeatureReleaseLink, Release } from '@/api-client';
import {
  handleListFeatureLinkedReleases,
  handleListReleases,
} from '@/api-client/msw.gen';
import { buildFeatureReleaseLink } from '@/test-fixtures/storybook-feature-catalog-fixtures';
import { unavailable } from './feature-story-data';

// Dates at noon, so that no zone moves a link to the day before or after.
const at = (day: string) => `${day}T12:00:00.000Z`;

const LONG_VERSION =
  'v2027.01.0-a-release-whose-version-is-so-long-that-it-has-to-wrap-inside-its-cell-rather-than-widen-the-table';

const release = (version: string, slug: string, day: string): Release => ({
  createdAt: at(day),
  createdBy: { id: 'user-ada', name: 'Ada Lovelace' },
  id: slug,
  slug,
  version,
});

/**
 * The Releases of the organization, the newest first as the API lists them: two linked to the
 * Feature of the stories, the others free.
 */
export const STORY_RELEASES: Release[] = [
  release(LONG_VERSION, 'release-long', '2026-03-27'),
  release('v1.6.0', 'release-1-6-0', '2026-03-25'),
  release('v1.5.0-rc1', 'release-1-5-0-rc1', '2026-03-20'),
  release('v1.4.0', 'release-1-4-0', '2026-03-12'),
  release('v1.3.0', 'release-1-3-0', '2026-02-20'),
];

const releaseLink = (slug: string, day: string) => {
  const known = STORY_RELEASES.find((candidate) => candidate.slug === slug);

  return buildFeatureReleaseLink({
    linkedAt: at(day),
    release: { id: known?.id, slug, version: known?.version ?? slug },
  });
};

/** Newest link first, each made after its Release was declared. */
export const LIVE_RELEASE_LINKS: FeatureReleaseLink[] = [
  releaseLink('release-1-6-0', '2026-03-26'),
  releaseLink('release-1-4-0', '2026-03-13'),
];

/** A link someone unlinked, and one whose Release was deleted. */
export const ENDED_RELEASE_LINKS: FeatureReleaseLink[] = [
  buildFeatureReleaseLink({
    ended: { as: 'UNLINKED', at: at('2026-03-05') },
    linkedAt: at('2026-02-21'),
    release: { id: 'release-1-3-0', slug: 'release-1-3-0', version: 'v1.3.0' },
  }),
  buildFeatureReleaseLink({
    ended: { as: 'DELETED', at: at('2026-02-27') },
    linkedAt: at('2026-01-23'),
    release: { id: null, slug: 'release-1-2-0', version: 'v1.2.0' },
  }),
];

/** A long version in a link. */
export const LONG_VERSION_LINK = releaseLink('release-long', '2026-03-28');

/**
 * What the links of the Feature and the Releases of the organization answer: the live links, with
 * the ended ones after them when the read asks for them.
 */
export function releaseCardHandlers({
  ended = ENDED_RELEASE_LINKS,
  links = LIVE_RELEASE_LINKS,
  releases = STORY_RELEASES,
}: {
  ended?: FeatureReleaseLink[];
  links?: FeatureReleaseLink[];
  releases?: Release[];
} = {}) {
  return [
    handleListFeatureLinkedReleases(({ request }) =>
      HttpResponse.json(
        new URL(request.url).searchParams.get('includeEnded') === 'true'
          ? [...links, ...ended]
          : links,
      ),
    ),
    handleListReleases(() =>
      HttpResponse.json({ hasMore: false, items: releases }),
    ),
  ];
}

/** The links cannot be read. */
export const failedReleaseLinks = () =>
  handleListFeatureLinkedReleases(() =>
    unavailable('The links could not be read.'),
  );

/** The Releases of the organization cannot be read. */
export const failedReleases = () =>
  handleListReleases(() => unavailable('The releases could not be read.'));
