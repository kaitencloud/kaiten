import { useTranslation } from 'react-i18next';
import {
  LinkToFeatureFormDialog,
  useLinkFeatureEntitlement,
} from '@/domains/feature-catalog';

type LinkToFeatureDialogProps = {
  entitlementSlug: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
};

/**
 * The dialog that links the entitlement to a Feature, one it is not linked to yet, which a route
 * opens over the page of the entitlement. It is the `LinkToFeatureFormDialog` of the domain, which
 * says what it offers and when it says there is nothing to send. A link of an entitlement has no
 * role.
 */
export function LinkToFeatureDialog({
  entitlementSlug,
  ...dialog
}: LinkToFeatureDialogProps) {
  const { t } = useTranslation();
  const { isPending, mutateAsync } = useLinkFeatureEntitlement();

  return (
    <LinkToFeatureFormDialog
      {...dialog}
      link={({ featureSlug }) =>
        mutateAsync({ path: { entitlementSlug, featureSlug } })
      }
      linking={isPending}
      target={{ entitlement: entitlementSlug }}
      texts={{
        description: t(
          'Pages.Entitlements.Detail.Overview.features.Dialog.description',
        ),
        featureDescription: t(
          'Pages.Entitlements.Detail.Overview.features.Dialog.Descriptions.feature',
        ),
        linked: (name) =>
          t('Pages.Entitlements.Detail.Overview.features.Toasts.linked', {
            name,
          }),
        nothingLeft: t(
          'Pages.Entitlements.Detail.Overview.features.Dialog.nothingLeft',
        ),
      }}
    />
  );
}
