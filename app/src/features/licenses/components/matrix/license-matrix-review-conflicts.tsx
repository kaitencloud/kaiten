import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { MatrixSaveSnapshot } from '../../hooks/use-license-matrix-save';
import {
  type MatrixConflict,
  matrixConflictKey,
} from '../../utils/license-matrix-conflicts.utils';
import { useMatrixCellLabel } from './use-matrix-cell-label';

type LicenseMatrixReviewConflictsProps = {
  nameOf: (entitlementSlug: string) => string;
  onReload: () => void;
  snapshot: MatrixSaveSnapshot;
};

const CONFLICTS = 'Pages.Licenses.Matrix.Review.Conflicts';

/**
 * The cells saved by someone else since the matrix read them, found by the
 * read the save makes before it writes. Saving then writes the person's
 * values over theirs; "Reload" takes theirs.
 */
export function LicenseMatrixReviewConflicts({
  nameOf,
  onReload,
  snapshot,
}: LicenseMatrixReviewConflictsProps) {
  const { t } = useTranslation();
  const cellLabel = useMatrixCellLabel();
  if (snapshot.conflicts.length === 0) return null;

  function renderConflict(conflict: MatrixConflict) {
    const license = snapshot.fresh.get(conflict.edit.versionSlug)?.license;

    return (
      <li key={matrixConflictKey(conflict)}>
        {t(`${CONFLICTS}.item`, {
          after: cellLabel(conflict.edit.after),
          license: license?.name ?? conflict.edit.versionSlug,
          name: nameOf(conflict.edit.entitlementSlug),
          now: cellLabel(conflict.now),
          number: license?.version,
        })}
      </li>
    );
  }

  return (
    <Alert variant="destructive">
      <TriangleAlert aria-hidden="true" />
      <AlertTitle>{t(`${CONFLICTS}.title`)}</AlertTitle>
      <AlertDescription className="flex flex-col gap-2">
        <p>{t(`${CONFLICTS}.description`)}</p>
        <ul className="list-disc pl-5">
          {snapshot.conflicts.map(renderConflict)}
        </ul>
        <Button
          className="self-start"
          onClick={onReload}
          size="sm"
          type="button"
          variant="outline"
        >
          {t(`${CONFLICTS}.reload`)}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
