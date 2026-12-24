import type { FeatureReleaseLink, FeatureWarningZone } from '@/api-client';
import { zFeatureReleaseLink } from '@/api-client/zod.gen';
import { parseContract } from '../contracts/openapi-contract';
import { BillingProblem } from './billing-problem';
import { FeatureCatalogLinkOperations } from './feature-catalog-link-operations';
import {
  checkLinkListQuery,
  type LinkListQuery,
} from './feature-catalog-queries';
import { clone, quoted } from './feature-catalog-rules';
import type {
  FeatureCatalogRelease,
  ZoneSource,
} from './feature-catalog-types';

/**
 * The operations on the Releases named as carrying a Feature
 * (`api/internal/modules/features/linkfeaturetorelease`,
 * `unlinkfeaturefromrelease`, `listfeaturelinkedreleases`) and what the deletion
 * of a Release does to them. A Release that is named or withdrawn is one fact:
 * the entry of the list, the entry of the Feature's history and the date are
 * written together at one instant. Neither the Feature's own row nor the Release
 * changes. An entry follows the Release's id, never its slug.
 */
export abstract class FeatureCatalogReleaseOperations extends FeatureCatalogLinkOperations {
  private zoneSource: ZoneSource | undefined;

  /**
   * Where the deployment zones are, when the page serves the Releases: the model
   * holds none of its own, so without a source no zone runs anything.
   */
  linkZones(source: ZoneSource) {
    this.zoneSource = source;
  }

  /**
   * `PUT /features/{featureSlug}/releases/{releaseSlug}`: the Release is named
   * as carrying the Feature, which any number of Features may name. A pair that
   * is already recorded writes nothing and answers the entry as it is.
   */
  linkFeatureToRelease(slug: string, releaseSlug: string): FeatureReleaseLink {
    this.begin('linkFeatureToRelease');
    this.require(slug, 'LinkFeatureToRelease');
    const release = this.releaseNamed(releaseSlug, 'LinkFeatureToRelease');
    const held = this.liveReleaseLink(slug, release.id);
    if (held) {
      return this.checkedReleaseLink(held);
    }
    const at = this.tick();
    const link: FeatureReleaseLink = {
      endedAs: null,
      endedAt: null,
      endedBy: null,
      id: this.linkId('release'),
      linkedAt: at,
      linkedBy: clone(this.user),
      release: {
        id: release.id,
        slug: release.slug,
        version: release.version,
      },
    };
    this.addReleaseLink(slug, link);
    this.recordCarried(slug, 'LINKED', release, at);

    return this.checkedReleaseLink(link);
  }

  /**
   * `DELETE /features/{featureSlug}/releases/{releaseSlug}`: the entry ends and
   * is kept, with the slug and the version of the Release. The pair may be
   * recorded again, as a new entry.
   */
  unlinkFeatureFromRelease(slug: string, releaseSlug: string) {
    this.begin('unlinkFeatureFromRelease');
    this.require(slug, 'UnlinkFeatureFromRelease');
    const release = this.releaseNamed(releaseSlug, 'UnlinkFeatureFromRelease');
    const link = this.liveReleaseLink(slug, release.id);
    if (!link) {
      throw new BillingProblem(
        404,
        'UnlinkFeatureFromRelease.NotLinked',
        `Release ${quoted(releaseSlug)} is not named for Feature ${quoted(slug)}`,
      );
    }
    const at = this.tick();
    this.endReleaseLink(link, release, 'UNLINKED', at);
    this.recordCarried(slug, 'UNLINKED', release, at);
  }

  /**
   * `GET /features/{featureSlug}/releases`: the live entries, by the date each
   * Release was named, newest first, and with `includeEnded` the ended ones
   * after them in the same order. An array of every entry, not a page.
   */
  listFeatureLinkedReleases(
    slug: string,
    query: LinkListQuery = {},
  ): FeatureReleaseLink[] {
    this.begin('listFeatureLinkedReleases');
    const includeEnded = checkLinkListQuery(query);
    this.require(slug, 'ListFeatureLinkedReleases');

    return this.listedReleaseLinks(slug, includeEnded).map((link) =>
      parseContract(
        zFeatureReleaseLink,
        link,
        `link of ${slug} to ${link.release.slug}`,
      ),
    );
  }

  /**
   * The live entries that name the Release end as DELETED, each with the
   * Feature's history entry, at one instant and in the order of the Features'
   * ids; then the Release is no one's, so every entry that named it, ended
   * earlier included, names no id. A Release nothing names writes nothing.
   */
  override releaseDeleted(release: FeatureCatalogRelease) {
    const ended = Object.keys(this.releaseLinks)
      .flatMap((slug) => {
        const link = this.liveReleaseLink(slug, release.id);

        return link ? [{ link, slug }] : [];
      })
      .sort((left, right) => this.orderOf(left.slug, right.slug));
    if (ended.length > 0) {
      const at = this.tick();
      for (const { link, slug } of ended) {
        this.endReleaseLink(link, release, 'DELETED', at);
        this.recordCarried(slug, 'DELETED', release, at);
      }
    }
    for (const link of Object.values(this.releaseLinks).flat()) {
      if (link.release.id === release.id) {
        link.release.id = null;
      }
    }
    super.releaseDeleted(release);
  }

  /**
   * Whether the Release that has this slug now is named as carrying the Feature, by an entry
   * that has not ended. A slug no Release has is named by none.
   */
  protected carriesRelease(slug: string, releaseSlug: string): boolean {
    const release = this.knownReleases().find(
      (known) => known.slug === releaseSlug,
    );

    return (
      release !== undefined &&
      this.liveReleaseLink(slug, release.id) !== undefined
    );
  }

  /** Whether any Release is named as carrying the Feature, by an entry that has not ended. */
  protected carriesAnyRelease(slug: string): boolean {
    return this.releaseLinksOf(slug).some(({ endedAt }) => endedAt === null);
  }

  /**
   * The deployment zones whose current Release is named as carrying the Feature, by name then
   * id. A zone that has since moved on to another Release is not one of them.
   */
  protected carryingZones(slug: string): FeatureWarningZone[] {
    return (this.zoneSource?.() ?? [])
      .filter(
        ({ releaseId }) =>
          releaseId !== undefined &&
          this.liveReleaseLink(slug, releaseId) !== undefined,
      )
      .sort(
        (left, right) =>
          left.name.localeCompare(right.name) || (left.id < right.id ? -1 : 1),
      )
      .flatMap(({ name, slug: zoneSlug }) =>
        zoneSlug ? [{ name, slug: zoneSlug }] : [],
      );
  }

  private liveReleaseLink(slug: string, releaseId: string) {
    return this.releaseLinksOf(slug).find(
      (held) => held.endedAt === null && held.release.id === releaseId,
    );
  }

  /** An entry ends keeping the slug and the version its Release has at that instant. */
  private endReleaseLink(
    link: FeatureReleaseLink,
    release: FeatureCatalogRelease,
    endedAs: 'DELETED' | 'UNLINKED',
    at: string,
  ) {
    link.endedAs = endedAs;
    link.endedAt = at;
    link.endedBy = clone(this.user);
    link.release = {
      id: release.id,
      slug: release.slug,
      version: release.version,
    };
  }

  private checkedReleaseLink(link: FeatureReleaseLink): FeatureReleaseLink {
    return parseContract(
      zFeatureReleaseLink,
      this.presentReleaseLink(link),
      `FeatureCatalogAppModel link of ${link.release.slug}`,
    );
  }
}
