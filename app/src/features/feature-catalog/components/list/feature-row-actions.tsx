import { Link } from '@tanstack/react-router';
import { Pencil } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import { TableActionButton, TableActions } from '@/functionals/table';
import { useFeatureWriteAccess } from '../../hooks';

type FeatureRowActionsProps = {
  feature: Feature;
};

/**
 * What a session that may write a Feature can do to it from its row: edit it, which opens
 * its dialog over the page of the Feature. A session that may not is given none, and
 * nothing while its scopes are being read.
 */
export function FeatureRowActions({ feature }: FeatureRowActionsProps) {
  const { t } = useTranslation();
  const access = useFeatureWriteAccess();

  if (!access.allowed) {
    return null;
  }

  return (
    <TableActions>
      <TableActionButton
        asChild
        tooltip={t('Pages.Features.List.Actions.edit', { name: feature.name })}
      >
        <Link
          params={{ featureSlug: feature.slug }}
          search={{ mode: 'configure' }}
          to="/catalog/features/$featureSlug"
        >
          <Pencil className="size-4" />
        </Link>
      </TableActionButton>
    </TableActions>
  );
}
