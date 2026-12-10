import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  MatrixColumnPlan,
  MatrixPlannedNoteChange,
} from '../../utils/license-matrix-save.utils';
import { useMatrixNoteLabel } from './use-matrix-cell-label';

const REVIEW = 'Pages.Licenses.Matrix.Review';

/**
 * What a section of the review writes of the notes: each cell's note before
 * and after, and, for a new draft, how many notes it takes from its base.
 */
export function LicenseMatrixReviewNotes({
  nameOf,
  plan,
}: {
  nameOf: (entitlementSlug: string) => string;
  plan: MatrixColumnPlan;
}) {
  const { t } = useTranslation();
  const noteLabel = useMatrixNoteLabel();
  const { changes, copied } = plan.notes;

  function renderChange(change: MatrixPlannedNoteChange) {
    const before = noteLabel(change.before);
    const after = noteLabel(change.after);

    return (
      <li
        className="flex flex-col gap-0.5 px-3 py-2"
        key={change.entitlementSlug}
      >
        <span className="font-medium">
          {t(`${REVIEW}.noteOf`, { name: nameOf(change.entitlementSlug) })}
        </span>
        <span className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="sr-only">
            {t(`${REVIEW}.change`, { after, before })}
          </span>
          <s aria-hidden="true" className="break-all text-muted-foreground">
            {before}
          </s>
          <ArrowRight aria-hidden="true" className="size-3" />
          <span aria-hidden="true" className="break-all">
            {after}
          </span>
        </span>
      </li>
    );
  }

  return (
    <>
      {changes.length > 0 ? (
        <ul className="divide-y rounded-lg border text-sm">
          {changes.map(renderChange)}
        </ul>
      ) : null}
      {plan.create && copied.length > 0 && !plan.blocked ? (
        <p className="text-sm text-muted-foreground">
          {t(`${REVIEW}.notesCopied`, {
            count: copied.length,
            from: plan.source.version,
          })}
        </p>
      ) : null}
    </>
  );
}
