import { useTranslation } from 'react-i18next';
import {
  UnlinkLinkDialog,
  useUnlinkFeatureRelease,
} from '@/domains/feature-catalog';

type UnlinkFromFeatureDialogProps = {
  /** What the Feature is called on the card, which tells two of the same name apart. */
  featureName: string;
  featureSlug: string;
  /** The control that takes the focus once the Feature is unlinked. */
  focusAfterUnlink: () => HTMLElement | null;
  onClose: () => void;
  releaseSlug: string;
};

/**
 * Asks before the Release is unlinked from a Feature: the link ends, and the Feature keeps it in
 * its history. A refusal is read in the confirmation, which stays open.
 */
export function UnlinkFromFeatureDialog({
  featureName: name,
  featureSlug,
  focusAfterUnlink,
  onClose,
  releaseSlug,
}: UnlinkFromFeatureDialogProps) {
  const { t } = useTranslation();
  const { mutateAsync } = useUnlinkFeatureRelease();

  return (
    <UnlinkLinkDialog
      featureName={name}
      focusAfterUnlink={focusAfterUnlink}
      onClose={onClose}
      texts={{
        confirm: t('Pages.Releases.Detail.Overview.features.Unlink.confirm'),
        description: t(
          'Pages.Releases.Detail.Overview.features.Unlink.description',
        ),
        title: t('Pages.Releases.Detail.Overview.features.Unlink.title', {
          name,
        }),
        unlinked: t('Pages.Releases.Detail.Overview.features.Toasts.unlinked', {
          name,
        }),
      }}
      unlink={() => mutateAsync({ path: { featureSlug, releaseSlug } })}
    />
  );
}
