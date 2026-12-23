import type {
  FeatureEntitlementLink,
  FeatureFlagLink,
  FeatureFlagLinkChange,
} from '@/api-client';
import {
  zFeatureEntitlementLink,
  zFeatureFlagLink,
} from '@/api-client/zod.gen';
import { parseContract } from '../contracts/openapi-contract';
import { BillingProblem } from './billing-problem';
import { checkFlagLinkBody } from './feature-catalog-checks';
import { FeatureCatalogLinkStore } from './feature-catalog-link-store';
import {
  checkLinkListQuery,
  type LinkListQuery,
} from './feature-catalog-queries';
import { clone, quoted } from './feature-catalog-rules';
import type {
  FeatureCatalogOperation,
  FeatureFlagRole,
} from './feature-catalog-types';

/** An object that was deleted, as the Feature's links ended by it name it. */
type DeletedObject = { id: string; name: string; slug: string };

/**
 * The operations of the Features' links to feature flags and to entitlements
 * (`api/internal/modules/features/link*`, `unlink*`, `listfeaturelinked*`) and
 * what the deletion of a flag or an entitlement does to them
 * (`.../features/links`). A link that is made, changed or ended is one fact:
 * the link, the entry of the Feature's history and the date are written
 * together at one instant. Linking never changes the Feature's own row.
 */
export abstract class FeatureCatalogLinkOperations extends FeatureCatalogLinkStore {
  /** The arming of a spec, then the call: the first thing every operation does. */
  protected abstract begin(operation: FeatureCatalogOperation): void;

  /**
   * `PUT /features/{featureSlug}/feature-flags/{featureFlagSlug}`: the Feature
   * uses the flag, in the role the body names or in none. A flag serves one
   * Feature at a time, so one that another Feature has is refused, naming it.
   * The same link again writes nothing and answers it as it is; a link with
   * another role, or none, changes the role and records the one before.
   */
  linkFeatureToFlag(
    slug: string,
    flagSlug: string,
    body?: FeatureFlagLinkChange,
  ): FeatureFlagLink {
    this.begin('linkFeatureToFlag');
    const role: FeatureFlagRole | null = checkFlagLinkBody(body).role ?? null;
    this.require(slug, 'LinkFeatureToFlag');
    const flag = this.flagNamed(flagSlug, 'LinkFeatureToFlag');
    const held = this.liveFlagLink(flag.id);
    if (held && held.featureSlug !== slug) {
      throw new BillingProblem(
        409,
        'LinkFeatureToFlag.FlagLinkedElsewhere',
        `Feature flag ${quoted(flag.slug)} is already linked to Feature ${quoted(held.featureSlug)}`,
      );
    }
    if (held && held.link.role === role) {
      return this.checkedFlagLink(held.link);
    }
    const at = this.tick();
    if (held) {
      const before = held.link.role;
      held.link.role = role;
      this.recordFlagLink(slug, 'ROLE_CHANGED', flag, role, before, at);

      return this.checkedFlagLink(held.link);
    }
    const link: FeatureFlagLink = {
      endedAs: null,
      endedAt: null,
      endedBy: null,
      flag: { id: flag.id, name: flag.name, slug: flag.slug, type: flag.type },
      id: this.linkId('flag'),
      linkedAt: at,
      linkedBy: clone(this.user),
      role,
    };
    this.addFlagLink(slug, link);
    this.recordFlagLink(slug, 'LINKED', flag, role, null, at);

    return this.checkedFlagLink(link);
  }

  /**
   * `DELETE /features/{featureSlug}/feature-flags/{featureFlagSlug}`: the link
   * ends and is kept, with the slug and the name the flag has at that instant;
   * the entry says the role it had. The pair may be linked again, as a new link.
   */
  unlinkFeatureFromFlag(slug: string, flagSlug: string) {
    this.begin('unlinkFeatureFromFlag');
    this.require(slug, 'UnlinkFeatureFromFlag');
    const flag = this.flagNamed(flagSlug, 'UnlinkFeatureFromFlag');
    const link = this.flagLinksOf(slug).find(
      (held) => held.endedAt === null && held.flag.id === flag.id,
    );
    if (!link) {
      throw new BillingProblem(
        404,
        'UnlinkFeatureFromFlag.NotLinked',
        `Feature ${quoted(slug)} is not linked to feature flag ${quoted(flagSlug)}`,
      );
    }
    const at = this.tick();
    this.endFlagLink(link, flag, 'UNLINKED', at);
    this.recordFlagLink(slug, 'UNLINKED', flag, link.role, null, at);
  }

  /**
   * `GET /features/{featureSlug}/feature-flags`: the live links, newest first,
   * and with `includeEnded` the ended ones after them, newest first. An array
   * of every link, not a page.
   */
  listFeatureLinkedFlags(
    slug: string,
    query: LinkListQuery = {},
  ): FeatureFlagLink[] {
    this.begin('listFeatureLinkedFlags');
    const includeEnded = checkLinkListQuery(query);
    this.require(slug, 'ListFeatureLinkedFlags');

    return this.listedFlagLinks(slug, includeEnded).map((link) =>
      parseContract(
        zFeatureFlagLink,
        link,
        `link of ${slug} to ${link.flag.slug}`,
      ),
    );
  }

  /**
   * `PUT /features/{featureSlug}/entitlements/{entitlementSlug}`: the Feature
   * is linked to the entitlement, which any number of Features may be. A
   * combined entitlement is never granted, so it is refused, and so is an AI
   * credit one while AI usage is off. The same link again writes nothing.
   */
  linkFeatureToEntitlement(
    slug: string,
    entitlementSlug: string,
  ): FeatureEntitlementLink {
    this.begin('linkFeatureToEntitlement');
    this.require(slug, 'LinkFeatureToEntitlement');
    const entitlement = this.entitlementNamed(
      entitlementSlug,
      'LinkFeatureToEntitlement',
    );
    this.requireAiFor(entitlement.type);
    if (entitlement.usageSource === 'COMBINED_USAGE') {
      throw new BillingProblem(
        422,
        'LinkFeatureToEntitlement.EntitlementIsCombined',
        'a combined entitlement is not granted, so a Feature cannot be linked to it: link its sources',
      );
    }
    const held = this.liveEntitlementLink(slug, entitlement.id);
    if (held) {
      return this.checkedEntitlementLink(held);
    }
    const at = this.tick();
    const link: FeatureEntitlementLink = {
      endedAs: null,
      endedAt: null,
      endedBy: null,
      entitlement: {
        id: entitlement.id,
        name: entitlement.name,
        slug: entitlement.slug,
        type: entitlement.type,
      },
      id: this.linkId('entitlement'),
      linkedAt: at,
      linkedBy: clone(this.user),
    };
    this.addEntitlementLink(slug, link);
    this.recordEntitlementLink(slug, 'LINKED', entitlement, at);

    return this.checkedEntitlementLink(link);
  }

  /** `DELETE /features/{featureSlug}/entitlements/{entitlementSlug}`: as the unlink of a flag, with no role. */
  unlinkFeatureFromEntitlement(slug: string, entitlementSlug: string) {
    this.begin('unlinkFeatureFromEntitlement');
    this.require(slug, 'UnlinkFeatureFromEntitlement');
    const entitlement = this.entitlementNamed(
      entitlementSlug,
      'UnlinkFeatureFromEntitlement',
    );
    this.requireAiFor(entitlement.type);
    const link = this.liveEntitlementLink(slug, entitlement.id);
    if (!link) {
      throw new BillingProblem(
        404,
        'UnlinkFeatureFromEntitlement.NotLinked',
        `Feature ${quoted(slug)} is not linked to entitlement ${quoted(entitlementSlug)}`,
      );
    }
    const at = this.tick();
    this.endEntitlementLink(link, entitlement, 'UNLINKED', at);
    this.recordEntitlementLink(slug, 'UNLINKED', entitlement, at);
  }

  /** `GET /features/{featureSlug}/entitlements`: as the list of the links to flags. */
  listFeatureLinkedEntitlements(
    slug: string,
    query: LinkListQuery = {},
  ): FeatureEntitlementLink[] {
    this.begin('listFeatureLinkedEntitlements');
    const includeEnded = checkLinkListQuery(query);
    this.require(slug, 'ListFeatureLinkedEntitlements');

    return this.listedEntitlementLinks(slug, includeEnded).map((link) =>
      parseContract(
        zFeatureEntitlementLink,
        link,
        `link of ${slug} to ${link.entitlement.slug}`,
      ),
    );
  }

  /**
   * A feature flag the organization deleted, through the model that serves
   * the flags: the live link it had ends as DELETED, with the Feature's entry
   * (the role the link had), at one instant; then the flag is no one's, so
   * every link and every entry that named it, ended earlier included, names no
   * id. Call it once the deletion was accepted: a refused one ends nothing.
   */
  flagDeleted(flag: DeletedObject) {
    const ended = Object.entries(this.flagLinks)
      .flatMap(([slug, links]) =>
        links
          .filter((link) => link.endedAt === null && link.flag.id === flag.id)
          .map((link) => ({ link, slug })),
      )
      .sort((left, right) => this.orderOf(left.slug, right.slug));
    if (ended.length > 0) {
      const at = this.tick();
      for (const { link, slug } of ended) {
        this.endFlagLink(link, flag, 'DELETED', at);
        this.recordFlagLink(slug, 'DELETED', flag, link.role, null, at);
      }
    }
    for (const link of Object.values(this.flagLinks).flat()) {
      if (link.flag.id === flag.id) {
        link.flag.id = null;
      }
    }
    for (const entry of Object.values(this.history).flat()) {
      if (entry.flagLink?.flag.id === flag.id) {
        entry.flagLink.flag.id = null;
      }
    }
    this.flags = this.flags.filter(({ id }) => id !== flag.id);
  }

  /** The same for an entitlement, whose links to several Features all end, in the order of the Features' ids. */
  entitlementDeleted(entitlement: DeletedObject) {
    const ended = Object.entries(this.entitlementLinks)
      .flatMap(([slug, links]) =>
        links
          .filter(
            (link) =>
              link.endedAt === null && link.entitlement.id === entitlement.id,
          )
          .map((link) => ({ link, slug })),
      )
      .sort((left, right) => this.orderOf(left.slug, right.slug));
    if (ended.length > 0) {
      const at = this.tick();
      for (const { link, slug } of ended) {
        this.endEntitlementLink(link, entitlement, 'DELETED', at);
        this.recordEntitlementLink(slug, 'DELETED', entitlement, at);
      }
    }
    for (const link of Object.values(this.entitlementLinks).flat()) {
      if (link.entitlement.id === entitlement.id) {
        link.entitlement.id = null;
      }
    }
    for (const entry of Object.values(this.history).flat()) {
      if (entry.entitlementLink?.entitlement.id === entitlement.id) {
        entry.entitlementLink.entitlement.id = null;
      }
    }
    this.entitlements = this.entitlements.filter(
      ({ id }) => id !== entitlement.id,
    );
  }

  /** An AI credit entitlement is offered, and so linked, as the entitlement routes offer it: not while AI is off. */
  private requireAiFor(type: string) {
    if (type === 'NUMBER_AI_CREDIT' && this.aiIsOff()) {
      throw new BillingProblem(
        403,
        'AIUsage.Disabled',
        'AI usage is disabled for this organization',
      );
    }
  }

  private liveEntitlementLink(slug: string, entitlementId: string) {
    return this.entitlementLinksOf(slug).find(
      (held) => held.endedAt === null && held.entitlement.id === entitlementId,
    );
  }

  /** The order the Features are locked in when a deletion ends several links: their ids. */
  protected orderOf(left: string, right: string) {
    const ids = [left, right].map((slug) => this.find(slug)?.id ?? slug);

    return (ids[0] ?? '') < (ids[1] ?? '')
      ? -1
      : (ids[0] ?? '') > (ids[1] ?? '')
        ? 1
        : 0;
  }

  /** A link ends keeping the slug and the name its flag has at that instant, and no longer knows its type. */
  private endFlagLink(
    link: FeatureFlagLink,
    flag: { name: string; slug: string },
    endedAs: 'DELETED' | 'UNLINKED',
    at: string,
  ) {
    link.endedAs = endedAs;
    link.endedAt = at;
    link.endedBy = clone(this.user);
    link.flag = {
      id: link.flag.id,
      name: flag.name,
      slug: flag.slug,
      type: null,
    };
  }

  private endEntitlementLink(
    link: FeatureEntitlementLink,
    entitlement: { name: string; slug: string },
    endedAs: 'DELETED' | 'UNLINKED',
    at: string,
  ) {
    link.endedAs = endedAs;
    link.endedAt = at;
    link.endedBy = clone(this.user);
    link.entitlement = {
      id: link.entitlement.id,
      name: entitlement.name,
      slug: entitlement.slug,
      type: null,
    };
  }

  private checkedFlagLink(link: FeatureFlagLink): FeatureFlagLink {
    return parseContract(
      zFeatureFlagLink,
      this.presentFlagLink(link),
      `FeatureCatalogAppModel link of ${link.flag.slug}`,
    );
  }

  private checkedEntitlementLink(
    link: FeatureEntitlementLink,
  ): FeatureEntitlementLink {
    return parseContract(
      zFeatureEntitlementLink,
      this.presentEntitlementLink(link),
      `FeatureCatalogAppModel link of ${link.entitlement.slug}`,
    );
  }
}
