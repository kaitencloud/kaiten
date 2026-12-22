import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import {
  UnlinkLinkDialog,
  useUnlinkFeatureEntitlement,
} from '@/domains/feature-catalog';

type UnlinkFromFeatureDialogProps = {
  entitlementSlug: string;
  feature: Feature;
  /** The control that takes the focus once the Feature is unlinked. */
  focusAfterUnlink: () => HTMLElement | null;
  onClose: () => void;
};

/**
 * Asks before the entitlement is unlinked from a Feature: the link ends, and the Feature keeps it
 * in its history. A refusal is read in the confirmation, which stays open.
 */
export function UnlinkFromFeatureDialog({
  entitlementSlug,
  feature,
  focusAfterUnlink,
  onClose,
}: UnlinkFromFeatureDialogProps) {
  const { t } = useTranslation();
  const { mutateAsync } = useUnlinkFeatureEntitlement();
  const { name, slug } = feature;

  return (
    <UnlinkLinkDialog
      featureName={name}
      focusAfterUnlink={focusAfterUnlink}
      onClose={onClose}
      texts={{
        confirm: t(
          'Pages.Entitlements.Detail.Overview.features.Unlink.confirm',
        ),
        description: t(
          'Pages.Entitlements.Detail.Overview.features.Unlink.description',
        ),
        title: t('Pages.Entitlements.Detail.Overview.features.Unlink.title', {
          name,
        }),
        unlinked: t(
          'Pages.Entitlements.Detail.Overview.features.Toasts.unlinked',
          { name },
        ),
      }}
      unlink={() =>
        mutateAsync({
          path: { entitlementSlug, featureSlug: slug },
        })
      }
    />
  );
}
