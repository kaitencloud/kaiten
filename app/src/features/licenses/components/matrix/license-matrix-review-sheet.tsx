import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { getApiErrorMessage } from '@/lib/errors';
import type { LicenseMatrixReview } from '../../hooks/use-license-matrix-review';
import type { MatrixSaveSnapshot } from '../../hooks/use-license-matrix-save';
import type { MatrixColumnPlan } from '../../utils/license-matrix-save.utils';
import { LicenseMatrixReviewColumn } from './license-matrix-review-column';
import { LicenseMatrixReviewConflicts } from './license-matrix-review-conflicts';

type LicenseMatrixReviewSheetProps = {
  nameOf: (entitlementSlug: string) => string;
  /** The number a new draft of a family gets, when it is known. */
  nextVersion: (familyKey: string) => string | undefined;
  review: LicenseMatrixReview;
};

const REVIEW = 'Pages.Licenses.Matrix.Review';

function ReviewReading() {
  const { t } = useTranslation();

  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground" role="status">
        {t(`${REVIEW}.reading`)}
      </p>
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

function ReviewColumns({
  nameOf,
  nextVersion,
  review,
  snapshot,
}: LicenseMatrixReviewSheetProps & { snapshot: MatrixSaveSnapshot }) {
  const { t } = useTranslation();

  function drop(plan: MatrixColumnPlan) {
    void review.drop(plan);
  }

  // Each plan says where its columns' changes go: the person's choice, or,
  // when the family's draft is gone or published since, a new draft.
  function renderPlan(plan: MatrixColumnPlan) {
    return (
      <LicenseMatrixReviewColumn
        key={`${plan.sourceSlug}:${plan.inPlace ? 'notes' : 'values'}`}
        nameOf={nameOf}
        nextVersion={nextVersion(plan.familyKey)}
        onChoose={review.choose}
        onDrop={drop}
        plan={plan}
      />
    );
  }

  return (
    <>
      {review.state.status === 'ready' && review.state.moved ? (
        <Alert>
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t(`${REVIEW}.Moved.title`)}</AlertTitle>
          <AlertDescription>
            {t(`${REVIEW}.Moved.description`)}
          </AlertDescription>
        </Alert>
      ) : null}
      <LicenseMatrixReviewConflicts
        nameOf={nameOf}
        onReload={() => void review.reload()}
        snapshot={snapshot}
      />
      {review.plans.map(renderPlan)}
    </>
  );
}

/**
 * What saving writes, licence by licence, read again from the server when the
 * sheet opens: where each column's changes go, each value before and after,
 * and the cells someone else saved meanwhile. Saving writes drafts only.
 *
 * While the save runs the sheet stays open and still: no Escape, no click
 * outside, no close button and none of its controls, so that nothing changes
 * the buffer the save is writing from. The save button the person pressed
 * keeps the focus inside the sheet (`aria-disabled`, not `disabled`, which
 * would drop it to the page behind), and the body, whose controls are all
 * disabled then, takes the keyboard's focus to scroll.
 */
export function LicenseMatrixReviewSheet(props: LicenseMatrixReviewSheetProps) {
  const { t } = useTranslation();
  const { review } = props;
  const { state } = review;
  const conflicts = state.status === 'ready' ? state.snapshot.conflicts : [];
  const canSave =
    state.status === 'ready' && review.plans.some((plan) => !plan.blocked);
  const { saving } = review;

  function saveLabel() {
    if (saving) return t(`${REVIEW}.saving`);
    return conflicts.length > 0
      ? t(`${REVIEW}.overwrite`)
      : t(`${REVIEW}.save`);
  }

  function renderBody() {
    switch (state.status) {
      case 'reading':
      case 'closed':
        return <ReviewReading />;
      case 'failed':
        return (
          <Alert variant="destructive">
            <AlertDescription className="flex flex-col gap-2">
              <p>
                {t(`${REVIEW}.readFailed`, {
                  reason: getApiErrorMessage(state.error, t),
                })}
              </p>
              <Button
                className="self-start"
                onClick={() => void review.load()}
                size="sm"
                type="button"
                variant="outline"
              >
                {t(`${REVIEW}.retry`)}
              </Button>
            </AlertDescription>
          </Alert>
        );
      case 'ready':
        return <ReviewColumns {...props} snapshot={state.snapshot} />;
    }
  }

  return (
    <Sheet
      onOpenChange={(open) => !open && !saving && review.close()}
      open={state.status !== 'closed'}
    >
      <SheetContent
        aria-busy={saving}
        className="w-full gap-0 sm:max-w-xl"
        showCloseButton={!saving}
      >
        <SheetHeader className="border-b">
          <SheetTitle>{t(`${REVIEW}.title`)}</SheetTitle>
          <SheetDescription>{t(`${REVIEW}.description`)}</SheetDescription>
        </SheetHeader>
        {/* Disabled as a whole while the save runs, and still read. */}
        <fieldset
          aria-label={saving ? t(`${REVIEW}.title`) : undefined}
          className="m-0 flex min-w-0 flex-1 flex-col gap-6 overflow-y-auto border-0 p-4"
          disabled={saving}
          tabIndex={saving ? 0 : undefined}
        >
          {renderBody()}
        </fieldset>
        <SheetFooter className="flex-row justify-end border-t">
          <Button
            disabled={saving}
            onClick={review.close}
            type="button"
            variant="outline"
          >
            {t(`${REVIEW}.keepEditing`)}
          </Button>
          <Button
            aria-disabled={saving || undefined}
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            disabled={!canSave && !saving}
            onClick={() => {
              if (!saving) void review.confirm();
            }}
            type="button"
          >
            {saveLabel()}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
