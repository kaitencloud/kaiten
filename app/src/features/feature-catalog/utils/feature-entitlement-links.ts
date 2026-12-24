import type { Entitlement, FeatureEntitlementLink } from '@/api-client';
import { isAiEntitlement } from '@/domains/ai-credits';
import { isGrantableEntitlement } from '@/domains/entitlement-usage';
import { isLiveLink, liveLinksFirst } from './feature-links';

/** What the card shows of a link to an entitlement. */
export type EntitlementLinkRow = {
  link: FeatureEntitlementLink;
  live: boolean;
  /** Where the entitlement's page is: its slug, which never changes, or none once it is gone. */
  pageSlug: string | null;
};

/**
 * The rows of the card: the live links first, then the ended ones. An entitlement keeps its
 * slug for good, so the link names its page for as long as the entitlement exists, which the
 * link says by its id.
 */
export function entitlementLinkRows(
  links: readonly FeatureEntitlementLink[],
): EntitlementLinkRow[] {
  return liveLinksFirst(links).map((link) => ({
    link,
    live: isLiveLink(link),
    pageSlug: link.entitlement.id === null ? null : link.entitlement.slug,
  }));
}

/** An entitlement a link can be made to: one with a slug, which the API names it by. */
export type LinkableEntitlement = Entitlement & { slug: string };

/**
 * The entitlements of the organization this Feature can be linked to: not the ones it is live
 * linked to, and not a combined one, which is never granted and which the API refuses. One with no
 * slug is left out, as the API names an entitlement by it. An AI credit entitlement is left out
 * while AI is not available to the organization, as the other pickers of entitlements do: the API
 * does not list it then, and the console does not ask for it.
 */
export function linkableEntitlements(
  entitlements: readonly Entitlement[],
  links: readonly FeatureEntitlementLink[],
  aiAvailable: boolean,
): LinkableEntitlement[] {
  const linked = new Set(
    links
      .filter(isLiveLink)
      .map((link) => link.entitlement.id ?? link.entitlement.slug),
  );

  return entitlements.filter(
    (entitlement): entitlement is LinkableEntitlement =>
      entitlement.slug !== undefined &&
      isGrantableEntitlement(entitlement) &&
      (aiAvailable || !isAiEntitlement(entitlement.type)) &&
      !linked.has(entitlement.id) &&
      !linked.has(entitlement.slug),
  );
}

/** What a picker shows of an entitlement: its name and, when the name is not it, its slug. */
export const entitlementChoiceLabel = (
  entitlement: LinkableEntitlement,
): string =>
  entitlement.name === entitlement.slug
    ? entitlement.slug
    : `${entitlement.name} (${entitlement.slug})`;
