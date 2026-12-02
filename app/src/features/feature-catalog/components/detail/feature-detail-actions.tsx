import { Link } from '@tanstack/react-router';
import { Archive, Pencil, Signpost } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import { Button } from '@/components/ui/button';
import { Page } from '@/functionals/page';
import { useFeatureWriteAccess } from '../../hooks/use-feature-write-access';
import { featureExit } from '../../utils/feature-list';
import { FeatureDeleteAction } from '../actions/feature-delete-action';
import { useFeatureStageDialog } from '../stage/use-feature-stage-dialog';

type FeatureDetailActionsProps = {
  feature: Feature;
};

/**
 * What a session that may write a Feature can do to it from its page, at the end of the
 * header: change its stage, edit it (which opens its dialog over the page), and then delete
 * it while the API says it can be, or else archive it, unless it is archived already. Both
 * ways out of a Feature are offered one at a time: one that left Planned is history and is
 * archived, which is a change of stage to Archived chosen in advance. A session that may not
 * write is given none, and nothing while its scopes are being read.
 */
export function FeatureDetailActions({ feature }: FeatureDetailActionsProps) {
  const { t } = useTranslation();
  const access = useFeatureWriteAccess();
  const { dialog, openFor } = useFeatureStageDialog([feature]);

  if (!access.allowed) {
    return null;
  }

  const exit = featureExit(feature);

  return (
    <Page.Actions>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          className="gap-2"
          onClick={() => openFor(feature)}
          type="button"
          variant="outline"
        >
          <Signpost className="size-4" />
          {t('Pages.Features.Detail.Actions.changeStage')}
        </Button>
        <Button
          className="gap-2"
          nativeButton={false}
          render={
            <Link
              params={{ featureSlug: feature.slug }}
              search={{ mode: 'configure' }}
              to="/catalog/features/$featureSlug"
            >
              <Pencil className="size-4" />
              {t('Common.edit')}
            </Link>
          }
          role="link"
          variant="outline"
        />
        {exit === 'delete' ? (
          <FeatureDeleteAction appearance="page" feature={feature} />
        ) : null}
        {exit === 'archive' ? (
          <Button
            className="gap-2"
            onClick={() => openFor(feature, 'ARCHIVED')}
            type="button"
            variant="outline"
          >
            <Archive className="size-4" />
            {t('Pages.Features.Detail.Actions.archive')}
          </Button>
        ) : null}
      </div>
      {dialog}
    </Page.Actions>
  );
}
