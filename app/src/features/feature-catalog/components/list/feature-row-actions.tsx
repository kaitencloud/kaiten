import { Signpost } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import {
  TableActionButton,
  TableActions,
  TableForbiddenDeleteButton,
} from '@/functionals/table';
import { useFeatureWriteAccess } from '../../hooks/use-feature-write-access';
import { featureExit } from '../../utils/feature-list';
import { FeatureDeleteAction } from '../actions/feature-delete-action';

type FeatureRowActionsProps = {
  feature: Feature;
  /** Opens the dialog of a change of stage for the Feature: it is the list's, not the row's. */
  onChangeStage: (feature: Feature) => void;
};

/**
 * What a session that may write a Feature can do to it from its row: change its stage and
 * delete it. Its fields are edited in place on its page, which the row leads to. A Feature that
 * left Planned cannot be deleted, so its delete is the disabled button that says it can only
 * be archived, which is done from its page; one that is archived already says that it stays as
 * history, since nothing is left to do to it. A session that may not write is given none, and
 * nothing while its scopes are being read.
 */
export function FeatureRowActions({
  feature,
  onChangeStage,
}: FeatureRowActionsProps) {
  const { t } = useTranslation();
  const access = useFeatureWriteAccess();

  if (!access.allowed) {
    return null;
  }
  const exit = featureExit(feature);

  return (
    <TableActions>
      <TableActionButton
        onClick={() => onChangeStage(feature)}
        tooltip={t('Pages.Features.List.Actions.changeStage', {
          name: feature.name,
        })}
      >
        <Signpost className="size-4" />
      </TableActionButton>
      {exit === 'delete' ? (
        <FeatureDeleteAction appearance="row" feature={feature} />
      ) : (
        <TableForbiddenDeleteButton
          label={t('Pages.Features.List.Actions.delete', {
            name: feature.name,
          })}
          message={
            exit === 'archived'
              ? t('Pages.Features.List.Actions.deleteForbiddenArchived')
              : t('Pages.Features.List.Actions.deleteForbidden')
          }
        />
      )}
    </TableActions>
  );
}
