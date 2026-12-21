import { useTranslation } from 'react-i18next';
import type { FeatureFlagLink } from '@/api-client';
import { useUnlinkFeatureFlag } from '../../hooks/use-feature-links';
import { UnlinkLinkDialog } from './shared/unlink-link-dialog';

type UnlinkFeatureFlagDialogProps = {
  featureSlug: string;
  /** The control that takes the focus once the flag is unlinked. */
  focusAfterUnlink: () => HTMLElement | null;
  link: FeatureFlagLink;
  onClose: () => void;
};

/**
 * Asks before a flag is unlinked: the link ends, and the Feature keeps it in its history. A
 * refusal is read in the confirmation, which stays open; a link someone unlinked first is refused
 * as not linked, and the card shows it gone behind the dialog.
 */
export function UnlinkFeatureFlagDialog({
  featureSlug,
  focusAfterUnlink,
  link,
  onClose,
}: UnlinkFeatureFlagDialogProps) {
  const { t } = useTranslation();
  const { mutateAsync } = useUnlinkFeatureFlag();
  const { name, slug } = link.flag;

  return (
    <UnlinkLinkDialog
      focusAfterUnlink={focusAfterUnlink}
      onClose={onClose}
      texts={{
        confirm: t('Pages.Features.Detail.Links.Flags.Unlink.confirm'),
        description: t('Pages.Features.Detail.Links.Flags.Unlink.description'),
        title: t('Pages.Features.Detail.Links.Flags.Unlink.title', { name }),
        unlinked: t('Pages.Features.Detail.Links.Flags.Toasts.unlinked', {
          name,
        }),
      }}
      unlink={() =>
        mutateAsync({ path: { featureFlagSlug: slug, featureSlug } })
      }
    />
  );
}
