import { useTranslation } from 'react-i18next';
import {
  LinkToFeatureFormDialog,
  useLinkFeatureRelease,
} from '@/domains/feature-catalog';

type LinkToFeatureDialogProps = {
  onOpenChange: (open: boolean) => void;
  open: boolean;
  releaseSlug: string;
};

/**
 * The dialog that links the Release to a Feature, one it is not linked to yet, which a route opens
 * over the page of the Release. It is the `LinkToFeatureFormDialog` of the domain, which says what
 * it offers and when it says there is nothing to send. A link of a Release has no role.
 */
export function LinkToFeatureDialog({
  releaseSlug,
  ...dialog
}: LinkToFeatureDialogProps) {
  const { t } = useTranslation();
  const { isPending, mutateAsync } = useLinkFeatureRelease();

  return (
    <LinkToFeatureFormDialog
      {...dialog}
      link={({ featureSlug }) =>
        mutateAsync({ path: { featureSlug, releaseSlug } })
      }
      linking={isPending}
      target={{ release: releaseSlug }}
      texts={{
        description: t(
          'Pages.Releases.Detail.Overview.features.Dialog.description',
        ),
        featureDescription: t(
          'Pages.Releases.Detail.Overview.features.Dialog.Descriptions.feature',
        ),
        linked: (name) =>
          t('Pages.Releases.Detail.Overview.features.Toasts.linked', {
            name,
          }),
        nothingLeft: t(
          'Pages.Releases.Detail.Overview.features.Dialog.nothingLeft',
        ),
      }}
    />
  );
}
