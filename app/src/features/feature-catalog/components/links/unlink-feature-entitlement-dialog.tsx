import { useTranslation } from 'react-i18next';
import type { FeatureEntitlementLink } from '@/api-client';
import { useUnlinkFeatureEntitlement } from '../../hooks/use-feature-links';
import { UnlinkLinkDialog } from './shared/unlink-link-dialog';

type UnlinkFeatureEntitlementDialogProps = {
  featureSlug: string;
  /** The control that takes the focus once the entitlement is unlinked. */
  focusAfterUnlink: () => HTMLElement | null;
  link: FeatureEntitlementLink;
  onClose: () => void;
};

/**
 * Asks before an entitlement is unlinked: the link ends, and the Feature keeps it in its history.
 * A refusal is read in the confirmation, which stays open; a link someone unlinked first is
 * refused as not linked, and the card shows it gone behind the dialog.
 */
export function UnlinkFeatureEntitlementDialog({
  featureSlug,
  focusAfterUnlink,
  link,
  onClose,
}: UnlinkFeatureEntitlementDialogProps) {
  const { t } = useTranslation();
  const { mutateAsync } = useUnlinkFeatureEntitlement();
  const { name, slug } = link.entitlement;

  return (
    <UnlinkLinkDialog
      focusAfterUnlink={focusAfterUnlink}
      onClose={onClose}
      texts={{
        confirm: t('Pages.Features.Detail.Links.Entitlements.Unlink.confirm'),
        description: t(
          'Pages.Features.Detail.Links.Entitlements.Unlink.description',
        ),
        title: t('Pages.Features.Detail.Links.Entitlements.Unlink.title', {
          name,
        }),
        unlinked: t(
          'Pages.Features.Detail.Links.Entitlements.Toasts.unlinked',
          {
            name,
          },
        ),
      }}
      unlink={() =>
        mutateAsync({ path: { entitlementSlug: slug, featureSlug } })
      }
    />
  );
}
