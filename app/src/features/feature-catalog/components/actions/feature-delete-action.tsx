import { Trash, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import { DeleteConfirmationDialog } from '@/components/dialog';
import { Button } from '@/components/ui/button';
import { TableActionButton } from '@/functionals/table';
import { useDeleteFeature } from '../../hooks/use-delete-feature';

type FeatureDeleteActionProps = {
  /** A destructive button in the header of the page of the Feature, or an icon in its row. */
  appearance: 'page' | 'row';
  feature: Feature;
};

/**
 * Deletes a Feature that never left Planned, after a confirmation that says what goes with
 * it: its history, and that its slug becomes free. It is offered for a Feature the API says
 * can be deleted and for a session that may write one, and the callers decide both; a race that
 * moves the Feature meanwhile is refused by the API, and the Feature is then read again, so
 * that the caller stops offering it. The trigger is inert while the delete is on its way.
 */
export function FeatureDeleteAction({
  appearance,
  feature,
}: FeatureDeleteActionProps) {
  const { t } = useTranslation();
  const { isPending, remove } = useDeleteFeature(feature.slug);

  const trigger =
    appearance === 'row' ? (
      <TableActionButton
        disabled={isPending}
        tooltip={t('Pages.Features.List.Actions.delete', {
          name: feature.name,
        })}
      >
        <Trash size={16} />
      </TableActionButton>
    ) : (
      <Button className="gap-2" disabled={isPending} variant="destructive">
        <Trash2 className="size-4" />
        {t('Common.delete')}
      </Button>
    );

  return (
    <DeleteConfirmationDialog
      cancelLabel={t('Common.cancel')}
      confirmLabel={t('Common.delete')}
      description={t('Pages.Features.Delete.description')}
      onConfirm={remove}
      title={t('Pages.Features.Delete.title', { name: feature.name })}
      trigger={trigger}
    />
  );
}
