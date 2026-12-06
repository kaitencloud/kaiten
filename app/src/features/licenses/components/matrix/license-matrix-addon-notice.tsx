import { useTranslation } from 'react-i18next';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

type LicenseMatrixAddonNoticeProps = {
  /** The names of the families whose add-on grants could not be read. */
  families: readonly string[];
  onRetry: () => void;
};

/**
 * Says which families' add-on grants could not be read, so that a cell
 * without an add-on mention there is not taken for one no add-on grants, and
 * offers to read them again. Nothing is drawn while every read answered.
 */
export function LicenseMatrixAddonNotice({
  families,
  onRetry,
}: LicenseMatrixAddonNoticeProps) {
  const { i18n, t } = useTranslation();
  if (families.length === 0) return null;
  const names = new Intl.ListFormat(i18n.language, {
    type: 'conjunction',
  }).format(families);

  return (
    <Alert variant="destructive">
      <AlertDescription className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p>
          {t('Pages.Licenses.Matrix.Addons.readFailed', { families: names })}
        </p>
        <Button onClick={onRetry} size="sm" type="button" variant="outline">
          {t('Pages.Licenses.Matrix.Addons.retry')}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
