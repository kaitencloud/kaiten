import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { CombinedGrant } from '@/domains/entitlement-usage';
import { formatDecimalQuantity } from '@/lib/decimal';
import type { ComputedPart } from '../../utils';

const KEY = 'Pages.Licenses.Entitlements.Computed';

/**
 * The words of a combined entitlement's total: the computed entitlements card
 * of a version and the matrix say it alike. The total in the language's
 * number format with every decimal it has, in its unit, or Unlimited; the
 * parts as "0.6 × AI Credits (1,000)", joined by "+".
 */
export function useComputedSumFormat() {
  const { i18n, t } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'en-US';

  return useMemo(() => {
    const amount = (limit: CombinedGrant) =>
      formatDecimalQuantity(limit.limit, locale);

    return {
      amount,
      parts: (parts: readonly ComputedPart[]) =>
        parts
          .map((part) =>
            t(part.grant === -1 ? `${KEY}.partUnlimited` : `${KEY}.part`, {
              grant: part.grant.toLocaleString(locale),
              name: part.name,
              weight: formatDecimalQuantity(part.weight, locale),
            }),
          )
          .join(' + '),
      total: (limit: CombinedGrant, unit: string | null | undefined) =>
        limit.unlimited
          ? t(`${KEY}.unlimited`)
          : `${amount(limit)}${unit ? ` ${unit}` : ''}`,
    };
  }, [locale, t]);
}
