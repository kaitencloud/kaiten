import { useTranslation } from 'react-i18next';
import { useAiAccess } from '@/domains/ai-credits';
import { useBillingCapabilities } from '@/domains/billing';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  matrixDiscardDescription,
  type MatrixUnfinishedDraft,
} from '../../utils/license-matrix-discard.utils';

type LicenseMatrixDiscardDialogProps = {
  /** The unsaved edits: of grants and of notes. */
  count: number;
  /** The drafts a save made and did not finish. */
  drafts: readonly MatrixUnfinishedDraft[];
  onCancel: () => void;
  onConfirm: () => void;
  open: boolean;
  /** The drafts that existed, on which a save wrote part of the changes and stopped, by name. */
  partial?: readonly string[];
};

/**
 * Asked before the matrix's unsaved changes are dropped: by "Discard", by
 * the List tab, or by leaving the page. The guard of the matrix opens it.
 * It says what is lost: the edits, none of which was sent, a draft a save
 * wrote part of them on keeping only that part, and, for a draft a save left
 * unfinished, what that draft will go without.
 */
export function LicenseMatrixDiscardDialog({
  count,
  drafts,
  onCancel,
  onConfirm,
  open,
  partial = [],
}: LicenseMatrixDiscardDialogProps) {
  const { i18n, t } = useTranslation();
  const access = useAiAccess();
  const { isEnabled: hasBilling } = useBillingCapabilities();
  const description = matrixDiscardDescription(
    t,
    i18n.language,
    count,
    drafts,
    {
      prices: hasBilling,
      rules:
        access.allows('listConversionRules') &&
        access.allows('createConversionRule'),
    },
    partial,
  );

  return (
    <AlertDialog onOpenChange={(next) => !next && onCancel()} open={open}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('Pages.Licenses.Matrix.Discard.title', {
              count: count + drafts.length,
            })}
          </AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>
            {t('Pages.Licenses.Matrix.Discard.keep')}
          </AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm} variant="destructive">
            {t('Pages.Licenses.Matrix.Discard.confirm')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
