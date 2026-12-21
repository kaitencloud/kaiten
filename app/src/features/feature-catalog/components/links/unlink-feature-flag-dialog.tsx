import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { FeatureFlagLink } from '@/api-client';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { ProblemAlert } from '@/domains/billing';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { useUnlinkFeatureFlag } from '../../hooks/use-feature-links';

type UnlinkFeatureFlagDialogProps = {
  featureSlug: string;
  link: FeatureFlagLink;
  onClose: () => void;
};

/**
 * Asks before a flag is unlinked: the link ends, and the Feature keeps it in its history. A
 * refusal is read here, where it was asked for, and the dialog stays open; a link someone
 * unlinked first is refused as not linked, and the card shows it gone behind the dialog.
 */
export function UnlinkFeatureFlagDialog({
  featureSlug,
  link,
  onClose,
}: UnlinkFeatureFlagDialogProps) {
  const { t } = useTranslation();
  const { isPending, mutateAsync } = useUnlinkFeatureFlag();
  const [error, setError] = useState<unknown>(null);
  const { name, slug } = link.flag;

  async function confirm() {
    setError(null);
    try {
      await mutateAsync({ path: { featureFlagSlug: slug, featureSlug } });
      toast.success(
        t('Pages.Features.Detail.Links.Flags.Toasts.unlinked', { name }),
      );
      onClose();
    } catch (failure) {
      setError(failure);
    }
  }

  const send = useSingleFlight(confirm);

  return (
    <AlertDialog onOpenChange={(open) => !open && onClose()} open>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('Pages.Features.Detail.Links.Flags.Unlink.title', { name })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('Pages.Features.Detail.Links.Flags.Unlink.description')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          <ProblemAlert error={error} onRetry={() => void send()} />
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel variant="outline">
            {t('Common.cancel')}
          </AlertDialogCancel>
          {/* Not an AlertDialogAction: that one closes the dialog, and a refusal has
              to be read where it was asked for. */}
          <Button
            disabled={isPending}
            onClick={() => void send()}
            type="button"
            variant="destructive"
          >
            {t('Pages.Features.Detail.Links.Flags.Unlink.confirm')}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
