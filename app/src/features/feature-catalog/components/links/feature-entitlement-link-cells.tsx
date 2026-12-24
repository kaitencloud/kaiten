import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { FeatureLinkedEntitlement } from '@/api-client';
import { Badge } from '@/components/ui/badge';
import { EMPTY_VALUE, EMPTY_VALUE_CLASS_NAME } from '@/domains/feature-catalog';
import type { EntitlementLinkRow } from '../../utils/feature-entitlement-links';

// The labels the entitlements feature gives its types, written out in full: no check reads a key
// built from a type at run time.
const TYPE_LABEL_KEYS = {
  BOOLEAN: 'Pages.Entitlements.EntitlementTypes.BOOLEAN',
  CONFIG: 'Pages.Entitlements.EntitlementTypes.CONFIG',
  NUMBER: 'Pages.Entitlements.EntitlementTypes.NUMBER',
  NUMBER_AI_CREDIT: 'Pages.Entitlements.EntitlementTypes.NUMBER_AI_CREDIT',
} as const satisfies Record<
  NonNullable<FeatureLinkedEntitlement['type']>,
  string
>;

/**
 * The entitlement a link names: its name and its slug. While the entitlement exists the name is a
 * link to its page; once it is gone, the name the entitlement had is plain text.
 */
export function EntitlementCell({ row }: { row: EntitlementLinkRow }) {
  const { entitlement } = row.link;

  return (
    <div className="space-y-0.5 whitespace-normal">
      <p className="font-medium wrap-anywhere">
        {row.pageSlug === null ? (
          entitlement.name
        ) : (
          <Link
            className="underline-offset-4 hover:underline"
            params={{ entitlementSlug: row.pageSlug }}
            to="/catalog/entitlements/$entitlementSlug"
          >
            {entitlement.name}
          </Link>
        )}
      </p>
      <p className="font-mono text-xs wrap-anywhere text-muted-foreground">
        {entitlement.slug}
      </p>
    </div>
  );
}

/** The type of the entitlement, which a link that ended no longer knows. */
export function EntitlementTypeCell({ row }: { row: EntitlementLinkRow }) {
  const { t } = useTranslation();
  const { type } = row.link.entitlement;

  return type ? (
    <Badge variant="secondary">{t(TYPE_LABEL_KEYS[type])}</Badge>
  ) : (
    <span className={EMPTY_VALUE_CLASS_NAME}>{EMPTY_VALUE}</span>
  );
}
