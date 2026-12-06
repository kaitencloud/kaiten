import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

type LicenseMatrixChangesBarProps = {
  /** Drafts a save made whose copy of prices is not finished. */
  copyCount?: number;
  /** Cells changed and not saved. */
  count: number;
  /** A save is running: nothing is discarded or reviewed meanwhile. */
  locked?: boolean;
  onDiscard: () => void;
  /** Opens the review of the changes; the button is absent until it is given. */
  onReview?: () => void;
  /** Versions with a cell changed. */
  versionCount: number;
};

/**
 * The line above the grid while cells are changed and not saved: how many,
 * on how many licences, and what to do with them.
 */
export function LicenseMatrixChangesBar({
  copyCount = 0,
  count,
  locked = false,
  onDiscard,
  onReview,
  versionCount,
}: LicenseMatrixChangesBarProps) {
  const { t } = useTranslation();
  if (count === 0 && copyCount === 0) return null;

  return (
    <div
      aria-label={t('Pages.Licenses.Matrix.Changes.region')}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2"
      role="region"
    >
      <span
        aria-hidden="true"
        className="size-1.5 shrink-0 rounded-full bg-primary"
      />
      <p className="text-sm" role="status">
        {count > 0 ? (
          <>
            <span className="font-medium">
              {t('Pages.Licenses.Matrix.Changes.count', { count })}
            </span>{' '}
            {t('Pages.Licenses.Matrix.Changes.versions', {
              count: versionCount,
            })}
          </>
        ) : null}
        {count > 0 && copyCount > 0 ? ' · ' : null}
        {copyCount > 0
          ? t('Pages.Licenses.Matrix.Changes.copies', { count: copyCount })
          : null}
      </p>
      <div className="flex items-center gap-2 sm:ml-auto">
        <Button
          disabled={locked}
          onClick={onDiscard}
          size="sm"
          type="button"
          variant="ghost"
        >
          {t('Pages.Licenses.Matrix.Changes.discard')}
        </Button>
        {onReview ? (
          <Button disabled={locked} onClick={onReview} size="sm" type="button">
            {t('Pages.Licenses.Matrix.Changes.review')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
