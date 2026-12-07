import { createConversionRule, listConversionRules } from '@/api-client';
import type { ConversionRule } from '@/api-client';

export type RuleCopyResult = { rule: ConversionRule; error?: unknown };

type CopyConversionRulesOptions = {
  /**
   * Skip the rules the target already has a copy of (same entitlement, model
   * and request type): what finishes a copy that stopped halfway.
   */
  skipCopied?: boolean;
};

const sameRule = (a: ConversionRule, b: ConversionRule) =>
  a.entitlementSlug === b.entitlementSlug &&
  (a.modelSlug ?? null) === (b.modelSlug ?? null) &&
  (a.requestType ?? null) === (b.requestType ?? null);

async function activeRules(licenseSlug: string) {
  const { data } = await listConversionRules({
    path: { licenseSlug },
    query: { status: 'ACTIVE' },
    throwOnError: true,
  });
  return data ?? [];
}

// Run after grants and before publish: a partially priced version must never
// become the family's automatically served newest published version.
export async function copyConversionRules(
  baseLicenseSlug: string,
  licenseSlug: string,
  { skipCopied = false }: CopyConversionRulesOptions = {},
): Promise<RuleCopyResult[]> {
  const rules = await activeRules(baseLicenseSlug);
  const copied = skipCopied ? await activeRules(licenseSlug) : [];
  const results: RuleCopyResult[] = [];
  for (const rule of rules) {
    if (copied.some((existing) => sameRule(existing, rule))) continue;
    try {
      await createConversionRule({
        path: { licenseSlug },
        body: {
          entitlementSlug: rule.entitlementSlug,
          modelSlug: rule.modelSlug,
          requestType: rule.requestType,
          rates: rule.rates,
          minimumCreditsPerRequest: rule.minimumCreditsPerRequest,
          maximumCreditsPerRequest: rule.maximumCreditsPerRequest,
          chargeOnError: rule.chargeOnError,
        },
        throwOnError: true,
      });
      results.push({ rule });
    } catch (error) {
      results.push({ rule, error });
    }
  }
  return results;
}
