import { HttpResponse } from 'msw';
import { useState } from 'react';
import { server } from '@/__tests__/msw-server';
import type { FeatureReleaseLink, Release } from '@/api-client';
import {
  handleLinkFeatureToRelease,
  handleListFeatureLinkedReleases,
  handleListReleases,
  handleUnlinkFeatureFromRelease,
} from '@/api-client/msw.gen';
import { buildFeatureReleaseLink } from '../../../../../e2e/app/_support/fixtures';
import { FeatureReleasesCard } from '../links/feature-releases-card';
import { renderScreen } from './feature-catalog-test-support';

/**
 * What the tests of the card of a Feature's Releases share: the Releases of an organization, the
 * links of a Feature to some of them, the API that serves them and records what the card writes,
 * and the scopes of the people who read the card.
 */

export const WRITER = ['read:features', 'write:features', 'read:releases'];
export const READER = ['read:features', 'read:releases'];
export const WRITER_WITHOUT_RELEASES = ['read:features', 'write:features'];

const release = (
  version: string,
  createdAt: string,
  slug?: string,
): Release => ({
  createdAt,
  createdBy: { id: 'user-ada', name: 'Ada Lovelace' },
  id: `release-${version}`,
  ...(slug === undefined ? {} : { slug }),
  version,
});

/**
 * The Releases as the API lists them, the newest first, which is not the order of their versions:
 * a fix of the 1.6 line came after the first 2.0.
 */
export const RELEASES: Release[] = [
  release('v1.6.1', '2026-03-28T09:00:00.000Z', 'release-1-6-1'),
  release('v2.0.0', '2026-03-27T09:00:00.000Z', 'release-2-0-0'),
  release('v1.6.0', '2026-03-25T09:00:00.000Z', 'release-1-6-0'),
  release('v1.4.0', '2026-03-12T09:00:00.000Z', 'release-1-4-0'),
  release('v1.3.0', '2026-02-20T09:00:00.000Z', 'release-1-3-0'),
  // No slug: the API names a Release by it, so such a Release cannot be linked.
  release('v0.9.0', '2026-01-02T09:00:00.000Z'),
];

/** A live entry for the Release `version` of `RELEASES`. */
const linkTo = (version: string, linkedAt: string) => {
  const known = RELEASES.find((candidate) => candidate.version === version);
  if (!known?.slug) {
    throw new Error(`No Release ${version} to link`);
  }

  return buildFeatureReleaseLink({
    linkedAt,
    release: { id: known.id, slug: known.slug, version },
  });
};

export const V160 = linkTo('v1.6.0', '2026-03-25T12:00:00.000Z');
export const V140 = linkTo('v1.4.0', '2026-03-13T12:00:00.000Z');
export const UNLINKED = buildFeatureReleaseLink({
  ended: { as: 'UNLINKED', at: '2026-03-14T12:00:00.000Z' },
  linkedAt: '2026-02-21T12:00:00.000Z',
  release: { id: 'release-v1.3.0', slug: 'release-1-3-0', version: 'v1.3.0' },
});
export const DELETED = buildFeatureReleaseLink({
  ended: { as: 'DELETED', at: '2026-02-27T12:00:00.000Z' },
  linkedAt: '2026-01-23T12:00:00.000Z',
  release: { id: null, slug: 'release-1-2-0', version: 'v1.2.0' },
});

/** What the card asked of the API, and what it wrote. */
export type Served = {
  /** The `includeEnded` of each read of the links, in the order they were made. */
  linkReads: boolean[];
  /** How many times the Releases of the organization were read. */
  releaseReads: { count: number };
  /** Each write to a link: the verb and the Release. */
  writes: Array<{ method: 'DELETE' | 'PUT'; release: string }>;
};

type ServeOptions = {
  ended?: FeatureReleaseLink[];
  /** The live links, which a write changes as the API would. */
  links?: FeatureReleaseLink[];
  releases?: Release[];
};

/**
 * Serves the links of the Feature and the Releases of the organization, and accepts the writes to
 * a link, changing the links the next read gives. A test overrides what it wants to refuse with
 * `server.use`.
 */
export function serveReleaseLinks({
  ended = [],
  links = [V160, V140],
  releases = RELEASES,
}: ServeOptions = {}): Served {
  const served: Served = {
    linkReads: [],
    releaseReads: { count: 0 },
    writes: [],
  };
  let live = [...links];
  server.use(
    handleListFeatureLinkedReleases(({ request }) => {
      const includeEnded =
        new URL(request.url).searchParams.get('includeEnded') === 'true';
      served.linkReads.push(includeEnded);

      return HttpResponse.json(includeEnded ? [...live, ...ended] : live);
    }),
    handleListReleases(() => {
      served.releaseReads.count += 1;

      return HttpResponse.json({ hasMore: false, items: releases });
    }),
    handleLinkFeatureToRelease(({ params }) => {
      const slug = String(params.releaseSlug);
      served.writes.push({ method: 'PUT', release: slug });
      const known = releases.find((candidate) => candidate.slug === slug);
      const link = buildFeatureReleaseLink({
        id: `link-to-${slug}`,
        release: { id: known?.id, slug, version: known?.version ?? slug },
      });
      live = [link, ...live.filter((held) => held.release.slug !== slug)];

      return HttpResponse.json(link);
    }),
    handleUnlinkFeatureFromRelease(({ params }) => {
      const slug = String(params.releaseSlug);
      served.writes.push({ method: 'DELETE', release: slug });
      live = live.filter((held) => held.release.slug !== slug);

      return new HttpResponse(null, { status: 204 });
    }),
  );

  return served;
}

/** The card, with what the page does for it: it holds whether the switch of the ended links is on. */
function Card({ initiallyShowEnded }: { initiallyShowEnded: boolean }) {
  const [showEnded, setShowEnded] = useState(initiallyShowEnded);

  return (
    <FeatureReleasesCard
      featureSlug="new-checkout"
      onShowEndedChange={setShowEnded}
      showEnded={showEnded}
    />
  );
}

/**
 * Renders the card of a Feature, in a session whose token carries `scopes`, with the switch of the
 * ended links off unless `showEnded` says otherwise.
 */
export const renderReleasesCard = (
  scopes: string[] = WRITER,
  { showEnded = false }: { showEnded?: boolean } = {},
) => renderScreen(<Card initiallyShowEnded={showEnded} />, scopes);
