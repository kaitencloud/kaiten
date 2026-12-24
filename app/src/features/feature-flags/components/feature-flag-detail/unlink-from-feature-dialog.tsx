import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import {
  UnlinkLinkDialog,
  useUnlinkFeatureFlag,
} from '@/domains/feature-catalog';

type UnlinkFromFeatureDialogProps = {
  feature: Feature;
  flagSlug: string;
  /** The control that takes the focus once the Feature is unlinked. */
  focusAfterUnlink: () => HTMLElement | null;
  onClose: () => void;
};

/**
 * Asks before the flag is unlinked from the Feature it serves: the link ends, and the Feature
 * keeps it in its history. A refusal is read in the confirmation, which stays open.
 */
export function UnlinkFromFeatureDialog({
  feature,
  flagSlug,
  focusAfterUnlink,
  onClose,
}: UnlinkFromFeatureDialogProps) {
  const { t } = useTranslation();
  const { mutateAsync } = useUnlinkFeatureFlag();
  const { name, slug } = feature;

  return (
    <UnlinkLinkDialog
      featureName={name}
      focusAfterUnlink={focusAfterUnlink}
      onClose={onClose}
      texts={{
        confirm: t('Pages.FeatureFlags.Detail.Overview.feature.Unlink.confirm'),
        description: t(
          'Pages.FeatureFlags.Detail.Overview.feature.Unlink.description',
        ),
        title: t('Pages.FeatureFlags.Detail.Overview.feature.Unlink.title', {
          name,
        }),
        unlinked: t(
          'Pages.FeatureFlags.Detail.Overview.feature.Toasts.unlinked',
          { name },
        ),
      }}
      unlink={() =>
        mutateAsync({
          path: { featureFlagSlug: flagSlug, featureSlug: slug },
        })
      }
    />
  );
}
