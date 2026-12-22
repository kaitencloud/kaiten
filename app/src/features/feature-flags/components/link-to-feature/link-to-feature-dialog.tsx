import { useTranslation } from 'react-i18next';
import {
  LinkToFeatureFormDialog,
  roleBodyOf,
  useLinkFeatureFlag,
} from '@/domains/feature-catalog';

type LinkToFeatureDialogProps = {
  flagSlug: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
};

/**
 * The dialog that links the flag to a Feature, with the role the Feature gives it if there is one,
 * which a route opens over the page of the flag. It is the `LinkToFeatureFormDialog` of the
 * domain, which says what it offers and when it says there is nothing to send.
 */
export function LinkToFeatureDialog({
  flagSlug,
  ...dialog
}: LinkToFeatureDialogProps) {
  const { t } = useTranslation();
  const { isPending, mutateAsync } = useLinkFeatureFlag();

  return (
    <LinkToFeatureFormDialog
      {...dialog}
      link={({ featureSlug, role }) =>
        mutateAsync({
          body: roleBodyOf(role),
          path: { featureFlagSlug: flagSlug, featureSlug },
        })
      }
      linking={isPending}
      target={{ flag: flagSlug }}
      texts={{
        description: t(
          'Pages.FeatureFlags.Detail.Overview.feature.Dialog.description',
        ),
        featureDescription: t(
          'Pages.FeatureFlags.Detail.Overview.feature.Dialog.Descriptions.feature',
        ),
        linked: (name) =>
          t('Pages.FeatureFlags.Detail.Overview.feature.Toasts.linked', {
            name,
          }),
        nothingLeft: t(
          'Pages.FeatureFlags.Detail.Overview.feature.Dialog.nothingLeft',
        ),
        roleDescription: t(
          'Pages.FeatureFlags.Detail.Overview.feature.Dialog.Descriptions.role',
        ),
      }}
    />
  );
}
