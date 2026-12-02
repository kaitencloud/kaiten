import { Link } from '@tanstack/react-router';
import { Pencil } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import { Button } from '@/components/ui/button';
import { Page } from '@/functionals/page';
import { useFeatureWriteAccess } from '../../hooks';

type FeatureDetailActionsProps = {
  feature: Feature;
};

/**
 * What a session that may write a Feature can do to it from its page, at the end of the
 * header: edit it, which opens its dialog over the page. A session that may not is given
 * none, and nothing while its scopes are being read.
 */
export function FeatureDetailActions({ feature }: FeatureDetailActionsProps) {
  const { t } = useTranslation();
  const access = useFeatureWriteAccess();

  if (!access.allowed) {
    return null;
  }

  return (
    <Page.Actions>
      <div className="flex flex-wrap items-center gap-2">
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
      </div>
    </Page.Actions>
  );
}
