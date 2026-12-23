import { z } from 'zod';
import type {
  FeatureEntitlementLink,
  FeatureFlagLink,
  FeatureHistoryEntry,
  FeatureReleaseLink,
} from '@/api-client';
import {
  zFeatureEntitlementLink,
  zFeatureFlagLink,
  zFeatureReleaseLink,
} from '@/api-client/zod.gen';
import { parseContract } from '../contracts/openapi-contract';
import type {
  FeatureCatalogSeed,
  LinkableEntitlement,
  LinkableFlag,
} from './feature-catalog-types';

const zFlag = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  type: z.enum(['boolean', 'string', 'number', 'object']),
});

const zEntitlement = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  type: z.enum(['BOOLEAN', 'NUMBER', 'CONFIG', 'NUMBER_AI_CREDIT']),
  usageSource: z.enum(['CALCULATED_USAGE', 'COMBINED_USAGE']).optional(),
});

/** What the links of a seed leave the model holding: the objects they name and the links themselves. */
export type FeatureCatalogLinks = {
  aiDisabled: boolean;
  entitlementLinks: Record<string, FeatureEntitlementLink[]>;
  entitlements: LinkableEntitlement[];
  flagLinks: Record<string, FeatureFlagLink[]>;
  flags: LinkableFlag[];
  grantedInstances: Record<string, string[]>;
  releaseLinks: Record<string, FeatureReleaseLink[]>;
};

type AnyLink = {
  endedAs: string | null;
  endedAt: string | null;
  endedBy: unknown;
  id: string;
  linkedAt: string;
};

/** What differs between the kinds of link, for the checks they share. */
type Kind<Link extends AnyLink> = {
  /** The action of the entry of this kind, if the entry is one. */
  actionOf: (entry: FeatureHistoryEntry) => string | undefined;
  name: string;
  /** The id of the object a link names, null once it is deleted. */
  objectIdOf: (link: Link) => string | null;
  /** The type a link names, which an ended link does not know; a Release has none. */
  typeOf: (link: Link) => string | null;
};

const flagKind: Kind<FeatureFlagLink> = {
  actionOf: (entry) => entry.flagLink?.action,
  name: 'feature flag',
  objectIdOf: (link) => link.flag.id,
  typeOf: (link) => link.flag.type,
};

const entitlementKind: Kind<FeatureEntitlementLink> = {
  actionOf: (entry) => entry.entitlementLink?.action,
  name: 'entitlement',
  objectIdOf: (link) => link.entitlement.id,
  typeOf: (link) => link.entitlement.type,
};

const releaseKind: Kind<FeatureReleaseLink> = {
  actionOf: (entry) =>
    entry.carried?.release ? entry.carried.action : undefined,
  name: 'Release',
  objectIdOf: (link) => link.release.id,
  typeOf: () => null,
};

/** The first value that comes twice. */
const firstRepeat = (values: readonly string[]) =>
  values.find((value, index) => values.indexOf(value) !== index);

/**
 * The links of one kind, held to what the API keeps: each against the generated
 * schema, each live or ended in every member that says so, every id named once,
 * an object linked live once where it serves one Feature at a time (a flag) and
 * once per Feature where it serves several (an entitlement, a Release), and
 * each Feature's links against its history, which holds the entry that made
 * each of them and the entry that ended each one that ended.
 */
function checkedLinks<Link extends AnyLink>(
  kind: Kind<Link>,
  links: Record<string, Link[]>,
  history: Record<string, readonly FeatureHistoryEntry[]>,
  oneFeatureAtATime: boolean,
  fail: (problem: string) => never,
): Record<string, Link[]> {
  const where = (slug: string) => `the ${kind.name} links of "${slug}"`;
  for (const slug of Object.keys(links)) {
    if (!history[slug]) {
      fail(`${where(slug)} are those of no Feature`);
    }
  }
  for (const [slug, entries] of Object.entries(history)) {
    const own = links[slug] ?? [];
    for (const link of own) {
      const live = link.endedAt === null;
      if (live) {
        if (
          link.endedBy !== null ||
          link.endedAs !== null ||
          kind.objectIdOf(link) === null
        ) {
          fail(
            `${where(slug)} hold a live link, ${link.id}, that is ended or names no ${kind.name}`,
          );
        }
      } else if (
        link.endedBy === null ||
        link.endedAs === null ||
        kind.typeOf(link) !== null ||
        Date.parse(link.endedAt ?? '') < Date.parse(link.linkedAt)
      ) {
        fail(
          `${where(slug)} hold an ended link, ${link.id}, with no author or no kind, a type, or an end before its start`,
        );
      }
    }
    const made = entries.filter(
      (entry) => kind.actionOf(entry) === 'LINKED',
    ).length;
    const ended = entries.filter((entry) =>
      ['UNLINKED', 'DELETED'].includes(kind.actionOf(entry) ?? ''),
    ).length;
    if (
      made !== own.length ||
      ended !== own.filter(({ endedAt }) => endedAt !== null).length
    ) {
      fail(`${where(slug)} and its history do not tell the same links`);
    }
  }
  const all = Object.values(links).flat();
  const repeatedId = firstRepeat(all.map(({ id }) => id));
  if (repeatedId) {
    fail(`two ${kind.name} links have the id "${repeatedId}"`);
  }
  const live = Object.entries(links).flatMap(([slug, own]) =>
    own
      .filter(({ endedAt }) => endedAt === null)
      .map(
        (link) =>
          `${oneFeatureAtATime ? '' : `${slug}:`}${kind.objectIdOf(link)}`,
      ),
  );
  const twice = firstRepeat(live);
  if (twice) {
    fail(
      oneFeatureAtATime
        ? `the ${kind.name} "${twice}" is linked live to more than one Feature`
        : `a Feature is linked live twice to the ${kind.name} "${twice}"`,
    );
  }

  return links;
}

/**
 * The links of a seed and the objects they name, checked. A Feature without
 * links has none, and a seed that says nothing of them has none at all.
 */
export function normalizeLinks(
  seed: FeatureCatalogSeed,
  history: Record<string, readonly FeatureHistoryEntry[]>,
): FeatureCatalogLinks {
  const label = 'FeatureCatalogAppModel seed';
  const fail = (problem: string): never => {
    throw new Error(`${label}: ${problem}`);
  };
  const flags = structuredClone(
    parseContract(z.array(zFlag), seed.flags ?? [], `${label}.flags`),
  );
  const entitlements = structuredClone(
    parseContract(
      z.array(zEntitlement),
      seed.entitlements ?? [],
      `${label}.entitlements`,
    ),
  );
  for (const [kind, objects] of [
    ['feature flag', flags],
    ['entitlement', entitlements],
  ] as const) {
    for (const member of ['id', 'slug'] as const) {
      const repeated = firstRepeat(objects.map((object) => object[member]));
      if (repeated) {
        fail(`two ${kind}s have the ${member} "${repeated}"`);
      }
    }
  }
  const flagLinks = structuredClone(
    parseContract(
      z.record(z.string(), z.array(zFeatureFlagLink)),
      seed.flagLinks ?? {},
      `${label}.flagLinks`,
    ),
  );
  const entitlementLinks = structuredClone(
    parseContract(
      z.record(z.string(), z.array(zFeatureEntitlementLink)),
      seed.entitlementLinks ?? {},
      `${label}.entitlementLinks`,
    ),
  );
  const releaseLinks = structuredClone(
    parseContract(
      z.record(z.string(), z.array(zFeatureReleaseLink)),
      seed.releaseLinks ?? {},
      `${label}.releaseLinks`,
    ),
  );
  const grantedInstances = structuredClone(
    parseContract(
      z.record(z.string(), z.array(z.string().min(1))),
      seed.grantedInstances ?? {},
      `${label}.grantedInstances`,
    ),
  );

  return {
    aiDisabled: seed.aiDisabled ?? false,
    entitlementLinks: checkedLinks(
      entitlementKind,
      entitlementLinks,
      history,
      false,
      fail,
    ),
    entitlements,
    flagLinks: checkedLinks(flagKind, flagLinks, history, true, fail),
    flags,
    grantedInstances,
    releaseLinks: checkedLinks(releaseKind, releaseLinks, history, false, fail),
  };
}
