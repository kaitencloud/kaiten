import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

type LicenseMatrixEditorFooterProps = {
  /** The editor's submit button, which applies the value to the cell. */
  children: ReactNode;
  onCancel: () => void;
  /** Puts the cell back to what was loaded; absent while the cell is not changed. */
  onRevert?: () => void;
};

/** The actions of a cell's editor: undo the change, cancel, apply. */
export function LicenseMatrixEditorFooter({
  children,
  onCancel,
  onRevert,
}: LicenseMatrixEditorFooterProps) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
      {onRevert ? (
        <Button
          className="mr-auto"
          onClick={onRevert}
          size="sm"
          type="button"
          variant="ghost"
        >
          {t('Pages.Licenses.Matrix.Editor.revert')}
        </Button>
      ) : null}
      <Button onClick={onCancel} size="sm" type="button" variant="outline">
        {t('Common.cancel')}
      </Button>
      {children}
    </div>
  );
}
