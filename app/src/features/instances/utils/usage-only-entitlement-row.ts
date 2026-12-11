import type { Entitlement, EntitlementUsage } from '@/api-client';
import {
  nameSources,
  readUsageSource,
  type UsageSourceLookup,
} from './combined-usage';
import type { InstanceEntitlementRow } from './instance-detail-entitlements.types';

/** What the catalogue of entitlements says of each, by slug. */
export type CatalogueLookups = {
  definitionBySlug: ReadonlyMap<string, Entitlement>;
  iconBySlug: ReadonlyMap<string, string | null>;
  nameBySlug: ReadonlyMap<string, string>;
  typeBySlug: ReadonlyMap<string, NonNullable<Entitlement['type']>>;
  usageSourceBySlug: UsageSourceLookup;
};

/** What the catalogue of entitlements says of each, by the slug the usage carries. */
export function buildCatalogueLookups(
  entitlements: readonly Entitlement[],
): CatalogueLookups {
  const bySlug = <T>(read: (entitlement: Entitlement) => T | undefined) =>
    new Map(
      entitlements.flatMap((entitlement) => {
        const value = read(entitlement);

        return entitlement.slug && value !== undefined
          ? [[entitlement.slug, value] as const]
          : [];
      }),
    );

  return {
    definitionBySlug: bySlug((entitlement) => entitlement),
    iconBySlug: bySlug((entitlement) => entitlement.icon ?? null),
    nameBySlug: bySlug((entitlement) => entitlement.name),
    typeBySlug: bySlug((entitlement) => entitlement.type),
    usageSourceBySlug: bySlug((entitlement) => entitlement.usageSource),
  };
}

/** Unknown catalogue data is not evidence of an additive counter or a warning. */
export const catalogueUsageFields = (definition?: Entitlement) => ({
  warningThresholdPercent: definition?.warningThresholdPercent ?? null,
  aggregationMethod: definition?.aggregationMethod ?? null,
  unitSingular:
    definition?.unitSingular && definition.unitPlural
      ? definition.unitSingular
      : null,
  unitPlural:
    definition?.unitSingular && definition.unitPlural
      ? definition.unitPlural
      : null,
});

const ROW_TYPES = {
  boolean: 'BOOLEAN',
  number: 'NUMBER',
  object: 'CONFIG',
} as const;

/**
 * The row of an entitlement the instance has a usage for and its license grants no
 * value of: add-ons or an exception grant it, and so the
 * row is read off the usage alone. The catalogue names it, by the slug the usage
 * carries; without a catalogue entry the slug does, and without a slug its id.
 *
 * The usage is the effective entitlement, so its `limit` is the cap and its
 * `limitCapExceededOveragePercent` the percent, as for a row the license grants.
 */
export function buildUsageOnlyRow(
  usage: EntitlementUsage,
  {
    definitionBySlug,
    iconBySlug,
    nameBySlug,
    typeBySlug,
    usageSourceBySlug,
  }: CatalogueLookups,
): InstanceEntitlementRow {
  const slug = usage.entitlementSlug || null;
  const type =
    ROW_TYPES[usage.limit?.type ?? usage.value?.type ?? 'number'] ?? 'NUMBER';

  return {
    entitlementId: usage.entitlementId,
    entitlementGroups: [],
    entitlementIcon: slug ? (iconBySlug.get(slug) ?? null) : null,
    entitlementName:
      (slug ? nameBySlug.get(slug) : undefined) ?? slug ?? usage.entitlementId,
    entitlementSlug: slug,
    entitlementType: type,
    catalogueEntitlementType: slug ? (typeBySlug.get(slug) ?? null) : null,
    ...catalogueUsageFields(slug ? definitionBySlug.get(slug) : undefined),
    value: usage.value?.type === 'number' ? (usage.value.value as number) : 0,
    currentPeriodStart: usage.currentPeriodStart ?? null,
    currentPeriodEnd: usage.currentPeriodEnd ?? null,
    threshold:
      usage.limit?.type === 'number' ? (usage.limit.value as number) : null,
    limitCapExceededOveragePercent:
      usage.limitCapExceededOveragePercent ?? null,
    enabled:
      usage.limit?.type === 'boolean'
        ? usage.limit.value
        : usage.value?.type === 'boolean'
          ? usage.value.value
          : null,
    source: usage.source ?? 'license',
    provenance: usage.provenance ?? null,
    usageSource: readUsageSource(usage, slug, usageSourceBySlug),
    sources: nameSources(usage, nameBySlug),
    resources: usage.resources ?? null,
  };
}
