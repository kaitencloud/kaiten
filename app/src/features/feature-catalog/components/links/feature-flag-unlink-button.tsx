import { Unlink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { FeatureFlagLink } from '@/api-client';
import { Button } from '@/components/ui/button';

type UnlinkFeatureFlagButtonProps = {
  link: FeatureFlagLink;
  onUnlink: (link: FeatureFlagLink) => void;
};

/**
 * The row action of a live link: it asks to unlink it, which the card confirms. The card holds
 * the confirmation, not the row, so that a refusal that makes the row go away is still read.
 */
export function UnlinkFeatureFlagButton({
  link,
  onUnlink,
}: UnlinkFeatureFlagButtonProps) {
  const { t } = useTranslation();

  return (
    <div className="flex h-8 items-center justify-end gap-1" data-row-actions>
      <Button
        aria-label={t('Pages.Features.Detail.Links.Flags.Actions.unlinkAria', {
          name: link.flag.name,
        })}
        className="gap-1"
        onClick={() => onUnlink(link)}
        size="sm"
        type="button"
        variant="ghost"
      >
        <Unlink aria-hidden className="size-3" />
        {t('Pages.Features.Detail.Links.Flags.Actions.unlink')}
      </Button>
    </div>
  );
}
