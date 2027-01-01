import type { FeatureReleaseLink } from '@/api-client';
import type { OrganizationRelease } from '../hooks/use-organization-releases';
import { isLiveLink, liveLinksFirst } from './feature-links';

/** What the card shows of a link to a Release. */
export type ReleaseLinkRow = {
  link: FeatureReleaseLink;
  live: boolean;
  /** Where the Release's page is: its slug, which never changes, or none once it is deleted. */
  pageSlug: string | null;
};

/**
 * The rows of the card: the live links first, then the ended ones. A Release keeps its slug for
 * good, so the link names its page for as long as the Release exists, which the link says by
 * its id.
 */
export function releaseLinkRows(
  links: readonly FeatureReleaseLink[],
): ReleaseLinkRow[] {
  return liveLinksFirst(links).map((link) => ({
    link,
    live: isLiveLink(link),
    pageSlug: link.release.id === null ? null : link.release.slug,
  }));
}

/**
 * The Releases this Feature can be linked to: those it is not live linked to, in the order the
 * API lists them. A link is told by the id of its Release and not by its slug, which another
 * Release can take once this one is deleted.
 */
export function linkableReleases(
  releases: readonly OrganizationRelease[],
  links: readonly FeatureReleaseLink[],
): OrganizationRelease[] {
  const linked = new Set(
    links.filter(isLiveLink).map((link) => link.release.id),
  );

  return releases.filter((release) => !linked.has(release.id));
}
