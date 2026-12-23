import type {
  FeatureEntitlementLink,
  FeatureFlagLink,
  FeatureHistoryEntry,
  FeatureReleaseLink,
} from '@/api-client';
import { BillingProblem } from './billing-problem';
import { normalizeLinks } from './feature-catalog-link-seed';
import { clone, listedLinks, quoted } from './feature-catalog-rules';
import { FeatureCatalogStore } from './feature-catalog-store';
import type {
  EntitlementSource,
  FeatureCatalogRelease,
  FeatureCatalogSeed,
  FeatureFlagRole,
  FlagSource,
  LinkableEntitlement,
  LinkableFlag,
  StoredFeature,
} from './feature-catalog-types';

/** What a link to an object names of it at the instant of a fact: the entry keeps it. */
type NamedObject = { id: string | null; name: string; slug: string };

/**
 * What the model holds of the Features' links to feature flags, to entitlements
 * and to Releases, as the database holds it: the links of each Feature (live and
 * ended, the ended kept with the copy of what they named), and the objects a
 * link may name. Those are the organization's, which the models of the flags,
 * of the entitlements and of the Releases serve when the page serves them too,
 * and otherwise the model's own. A live link shows the object as it is now, an
 * ended one as it was when the link ended.
 */
export abstract class FeatureCatalogLinkStore extends FeatureCatalogStore {
  protected aiDisabled: boolean;
  protected entitlementLinks: Record<string, FeatureEntitlementLink[]>;
  protected entitlements: LinkableEntitlement[];
  protected flagLinks: Record<string, FeatureFlagLink[]>;
  protected flags: LinkableFlag[];
  protected grantedInstances: Record<string, string[]>;
  protected releaseLinks: Record<string, FeatureReleaseLink[]>;
  private aiSource: (() => boolean) | undefined;
  private entitlementSource: EntitlementSource | undefined;
  private flagSource: FlagSource | undefined;
  private linkCounter = 0;
  private readonly issuedLinkIds: Set<string>;

  constructor(seed: FeatureCatalogSeed = {}) {
    super(seed);
    const links = normalizeLinks(seed, this.history);
    this.aiDisabled = links.aiDisabled;
    this.entitlementLinks = links.entitlementLinks;
    this.entitlements = links.entitlements;
    this.flagLinks = links.flagLinks;
    this.flags = links.flags;
    this.grantedInstances = links.grantedInstances;
    this.releaseLinks = links.releaseLinks;
    this.issuedLinkIds = new Set(
      [
        ...Object.values(links.flagLinks),
        ...Object.values(links.entitlementLinks),
        ...Object.values(links.releaseLinks),
      ].flatMap((own) => own.map(({ id }) => id)),
    );
  }

  /**
   * Where the feature flags are when the page serves them too: the flags of
   * the organization are one table, so a flag created, renamed or deleted
   * there is the one a link names, or can no longer name, here. Without a
   * source the model's own flags are the organization's.
   */
  linkFlags(source: FlagSource) {
    this.flagSource = source;
  }

  /** The same for the entitlements. */
  linkEntitlements(source: EntitlementSource) {
    this.entitlementSource = source;
  }

  /** Whether AI usage is on, when the page says it elsewhere: it decides which entitlements may be linked. */
  linkAiPolicy(enabled: () => boolean) {
    this.aiSource = enabled;
  }

  /** Switches AI usage off or on for the organization, for a spec that links an AI credit entitlement. */
  setAiDisabled(disabled: boolean) {
    this.aiDisabled = disabled;
  }

  /**
   * Says which Instances are granted an entitlement, by their slugs: a move to
   * ARCHIVED of a Feature that is live linked to it warns of them, each
   * Instance counted once over all the entitlements the Feature is linked to.
   */
  setGrantedInstances(entitlementSlug: string, instances: readonly string[]) {
    this.grantedInstances[entitlementSlug] = [...new Set(instances)];
  }

  override snapshot() {
    return {
      ...super.snapshot(),
      entitlementLinks: Object.fromEntries(
        Object.keys(this.entitlementLinks).map((slug) => [
          slug,
          this.listedEntitlementLinks(slug, true),
        ]),
      ),
      flagLinks: Object.fromEntries(
        Object.keys(this.flagLinks).map((slug) => [
          slug,
          this.listedFlagLinks(slug, true),
        ]),
      ),
      releaseLinks: Object.fromEntries(
        Object.keys(this.releaseLinks).map((slug) => [
          slug,
          this.listedReleaseLinks(slug, true),
        ]),
      ),
    };
  }

  /** A Feature gone takes its links with it, and frees its flags. */
  protected override remove(row: StoredFeature) {
    super.remove(row);
    delete this.flagLinks[row.slug];
    delete this.entitlementLinks[row.slug];
    delete this.releaseLinks[row.slug];
  }

  protected aiIsOff(): boolean {
    return this.aiSource ? !this.aiSource() : this.aiDisabled;
  }

  protected knownFlags(): ReadonlyArray<LinkableFlag> {
    return this.flagSource
      ? this.flagSource().flatMap(({ id, name, slug, type }) =>
          slug ? [{ id, name, slug, type }] : [],
        )
      : this.flags;
  }

  protected knownEntitlements(): ReadonlyArray<LinkableEntitlement> {
    return this.entitlementSource
      ? this.entitlementSource().flatMap(
          ({ id, name, slug, type, usageSource }) =>
            slug
              ? [
                  {
                    id,
                    name,
                    slug,
                    type: type ?? 'BOOLEAN',
                    ...(usageSource ? { usageSource } : {}),
                  },
                ]
              : [],
        )
      : this.entitlements;
  }

  /** The flag of this slug, or `<operation>.FlagNotFound`. */
  protected flagNamed(slug: string, operation: string): LinkableFlag {
    const flag = this.knownFlags().find((known) => known.slug === slug);
    if (!flag) {
      throw new BillingProblem(
        404,
        `${operation}.FlagNotFound`,
        `Feature flag ${quoted(slug)} not found`,
      );
    }

    return flag;
  }

  /** The entitlement of this slug, or `<operation>.EntitlementNotFound`. */
  protected entitlementNamed(
    slug: string,
    operation: string,
  ): LinkableEntitlement {
    const entitlement = this.knownEntitlements().find(
      (known) => known.slug === slug,
    );
    if (!entitlement) {
      throw new BillingProblem(
        404,
        `${operation}.EntitlementNotFound`,
        `Entitlement ${quoted(slug)} not found`,
      );
    }

    return entitlement;
  }

  /** The links of a Feature to flags, as they are kept: reading them makes none. */
  protected flagLinksOf(slug: string): readonly FeatureFlagLink[] {
    return this.flagLinks[slug] ?? [];
  }

  protected entitlementLinksOf(
    slug: string,
  ): readonly FeatureEntitlementLink[] {
    return this.entitlementLinks[slug] ?? [];
  }

  protected releaseLinksOf(slug: string): readonly FeatureReleaseLink[] {
    return this.releaseLinks[slug] ?? [];
  }

  protected addReleaseLink(slug: string, link: FeatureReleaseLink) {
    (this.releaseLinks[slug] ??= []).push(link);
  }

  protected addFlagLink(slug: string, link: FeatureFlagLink) {
    (this.flagLinks[slug] ??= []).push(link);
  }

  protected addEntitlementLink(slug: string, link: FeatureEntitlementLink) {
    (this.entitlementLinks[slug] ??= []).push(link);
  }

  /** The live link of a flag, which is one Feature's at a time, and the slug of that Feature. */
  protected liveFlagLink(flagId: string) {
    for (const [featureSlug, links] of Object.entries(this.flagLinks)) {
      const link = links.find(
        (held) => held.endedAt === null && held.flag.id === flagId,
      );
      if (link) {
        return { featureSlug, link };
      }
    }

    return undefined;
  }

  /** A link as it is served: while it is live its flag is the flag as it is now. */
  protected presentFlagLink(link: FeatureFlagLink): FeatureFlagLink {
    const copy = clone(link);
    const flag =
      copy.endedAt === null
        ? this.knownFlags().find(({ id }) => id === copy.flag.id)
        : undefined;
    if (flag) {
      copy.flag = {
        id: flag.id,
        name: flag.name,
        slug: flag.slug,
        type: flag.type,
      };
    }

    return copy;
  }

  protected presentEntitlementLink(
    link: FeatureEntitlementLink,
  ): FeatureEntitlementLink {
    const copy = clone(link);
    const entitlement =
      copy.endedAt === null
        ? this.knownEntitlements().find(({ id }) => id === copy.entitlement.id)
        : undefined;
    if (entitlement) {
      copy.entitlement = {
        id: entitlement.id,
        name: entitlement.name,
        slug: entitlement.slug,
        type: entitlement.type,
      };
    }

    return copy;
  }

  /** A link as it is served: while it is live its Release is the Release as it is now. */
  protected presentReleaseLink(link: FeatureReleaseLink): FeatureReleaseLink {
    const copy = clone(link);
    const release =
      copy.endedAt === null
        ? this.knownReleases().find(({ id }) => id === copy.release.id)
        : undefined;
    if (release) {
      copy.release = {
        id: release.id,
        slug: release.slug,
        version: release.version,
      };
    }

    return copy;
  }

  /** The links of a Feature to flags in the order they are listed in, presented. */
  protected listedFlagLinks(
    slug: string,
    includeEnded: boolean,
  ): FeatureFlagLink[] {
    return listedLinks(this.flagLinks[slug] ?? [], includeEnded).map((link) =>
      this.presentFlagLink(link),
    );
  }

  protected listedEntitlementLinks(
    slug: string,
    includeEnded: boolean,
  ): FeatureEntitlementLink[] {
    return listedLinks(this.entitlementLinks[slug] ?? [], includeEnded).map(
      (link) => this.presentEntitlementLink(link),
    );
  }

  protected listedReleaseLinks(
    slug: string,
    includeEnded: boolean,
  ): FeatureReleaseLink[] {
    return listedLinks(this.releaseLinks[slug] ?? [], includeEnded).map(
      (link) => this.presentReleaseLink(link),
    );
  }

  /** How many Instances are granted at least one entitlement the Feature is live linked to. */
  protected grantedInstanceCount(slug: string): number {
    const granted = new Set(
      (this.entitlementLinks[slug] ?? [])
        .filter(({ endedAt }) => endedAt === null)
        .flatMap(
          ({ entitlement }) => this.grantedInstances[entitlement.slug] ?? [],
        ),
    );

    return granted.size;
  }

  /** A link that is new: the id is its own, whatever ids the world has held. */
  protected linkId(kind: 'entitlement' | 'flag' | 'release'): string {
    for (;;) {
      this.linkCounter += 1;
      const id = `feature-${kind}-link-${this.linkCounter}`;
      if (!this.issuedLinkIds.has(id)) {
        this.issuedLinkIds.add(id);

        return id;
      }
    }
  }

  /**
   * Records a fact of a link to a flag. The flag is named as it is at the
   * instant, and the entry carries the role the link has after the fact (the
   * role it had, for an unlink or a deletion) and, on a change of role, the
   * one before.
   */
  protected recordFlagLink(
    slug: string,
    action: NonNullable<FeatureHistoryEntry['flagLink']>['action'],
    flag: NamedObject,
    role: FeatureFlagRole | null,
    fromRole: FeatureFlagRole | null,
    at: string,
  ) {
    this.append(slug, {
      by: clone(this.user),
      flagLink: {
        action,
        flag: { id: flag.id, name: flag.name, slug: flag.slug },
        fromRole,
        role,
      },
      id: this.entryId(),
      kind: 'FLAG_LINK',
      occurredAt: at,
    });
  }

  protected recordEntitlementLink(
    slug: string,
    action: NonNullable<FeatureHistoryEntry['entitlementLink']>['action'],
    entitlement: NamedObject,
    at: string,
  ) {
    this.append(slug, {
      by: clone(this.user),
      entitlementLink: {
        action,
        entitlement: {
          id: entitlement.id,
          name: entitlement.name,
          slug: entitlement.slug,
        },
      },
      id: this.entryId(),
      kind: 'ENTITLEMENT_LINK',
      occurredAt: at,
    });
  }

  /**
   * Records a fact about a Release named as carrying the Feature. The entry
   * copies the slug and the version the Release has at that instant.
   */
  protected recordCarried(
    slug: string,
    action: NonNullable<FeatureHistoryEntry['carried']>['action'],
    release: FeatureCatalogRelease,
    at: string,
  ) {
    this.append(slug, {
      by: clone(this.user),
      carried: {
        action,
        release: {
          id: release.id,
          slug: release.slug,
          version: release.version,
        },
      },
      id: this.entryId(),
      kind: 'CARRIED',
      occurredAt: at,
    });
  }
}
