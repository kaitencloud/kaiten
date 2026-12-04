import { useTranslation } from 'react-i18next';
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

type LicenseMatrixDiscardDialogProps = {
  count: number;
  onCancel: () => void;
  onConfirm: () => void;
  open: boolean;
};

/**
 * Asked before the matrix's unsaved changes are dropped: by "Discard", by
 * the List tab, or by leaving the page. The guard of the matrix opens it.
 */
export function LicenseMatrixDiscardDialog({
  count,
  onCancel,
  onConfirm,
  open,
}: LicenseMatrixDiscardDialogProps) {
  const { t } = useTranslation();

  return (
    <AlertDialog onOpenChange={(next) => !next && onCancel()} open={open}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('Pages.Licenses.Matrix.Discard.title', { count })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('Pages.Licenses.Matrix.Discard.description')}
          </AlertDialogDescription>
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
