import { Link } from '@tanstack/react-router';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { isCombinedEntitlement } from '../../utils/license-matrix-cells.utils';
import type { MatrixRow } from '../../utils/license-matrix-rows.utils';

/**
 * The heading of a row: the entitlement, its slug, and what sets it apart: a
 * limit counted per resource, a combined entitlement that no version grants,
 * an entitlement repeated under its other groups.
 */
export const LicenseMatrixRowHead = memo(function LicenseMatrixRowHead({
  row,
}: {
  row: MatrixRow;
}) {
  const { t } = useTranslation();
  const { entitlement } = row;

  return (
    <div className="flex flex-col gap-0.5">
      <Link
        className="font-medium text-foreground hover:underline"
        params={{ entitlementSlug: row.slug }}
        to="/catalog/entitlements/$entitlementSlug"
      >
        {entitlement.name}
      </Link>
      <code className="truncate font-mono text-xs font-normal text-muted-foreground">
        {row.slug}
      </code>
      <span className="flex flex-wrap gap-1">
        {isCombinedEntitlement(entitlement) ? (
          <Badge variant="secondary">
            {t('Pages.Licenses.Matrix.Row.combined')}
          </Badge>
        ) : null}
        {entitlement.limitScope === 'RESOURCE' ? (
          <Badge variant="secondary">
            {t('Pages.Licenses.Matrix.Row.perResource')}
          </Badge>
        ) : null}
        {row.groupCount > 1 ? (
          <Badge variant="outline">
            {t('Pages.Licenses.Matrix.Row.otherGroups', {
              count: row.groupCount - 1,
            })}
          </Badge>
        ) : null}
      </span>
    </div>
  );
});
