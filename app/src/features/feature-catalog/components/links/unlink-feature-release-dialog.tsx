import { useTranslation } from 'react-i18next';
import type { FeatureReleaseLink } from '@/api-client';
import {
  UnlinkLinkDialog,
  useUnlinkFeatureRelease,
} from '@/domains/feature-catalog';

type UnlinkFeatureReleaseDialogProps = {
  featureSlug: string;
  /** The control that takes the focus once the Release is unlinked. */
  focusAfterUnlink: () => HTMLElement | null;
  link: FeatureReleaseLink;
  onClose: () => void;
};

/**
 * Asks before a Release is unlinked: the link ends, and the Feature keeps it in its history.
 * A refusal is read in the confirmation, which stays open; a link someone unlinked first is
 * refused as not linked, and the card shows it gone behind the dialog.
 */
export function UnlinkFeatureReleaseDialog({
  featureSlug,
  focusAfterUnlink,
  link,
  onClose,
}: UnlinkFeatureReleaseDialogProps) {
  const { t } = useTranslation();
  const { mutateAsync } = useUnlinkFeatureRelease();
  const { slug, version } = link.release;

  return (
    <UnlinkLinkDialog
      focusAfterUnlink={focusAfterUnlink}
      onClose={onClose}
      texts={{
        confirm: t('Pages.Features.Detail.Links.Releases.Unlink.confirm'),
        description: t(
          'Pages.Features.Detail.Links.Releases.Unlink.description',
        ),
        title: t('Pages.Features.Detail.Links.Releases.Unlink.title', {
          name: version,
        }),
        unlinked: t('Pages.Features.Detail.Links.Releases.Toasts.unlinked', {
          name: version,
        }),
      }}
      unlink={() => mutateAsync({ path: { featureSlug, releaseSlug: slug } })}
    />
  );
}
