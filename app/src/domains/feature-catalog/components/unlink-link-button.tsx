import { Unlink } from 'lucide-react';
import { Button } from '@/components/ui/button';

type UnlinkLinkButtonProps = {
  /** What the button is called for a screen reader: it names the link it ends. */
  ariaLabel: string;
  label: string;
  onUnlink: () => void;
};

/**
 * The row action of a live link: it asks to unlink it, which the card confirms. The card holds
 * the confirmation, not the row, so that a refusal that makes the row go away is still read.
 */
export function UnlinkLinkButton({
  ariaLabel,
  label,
  onUnlink,
}: UnlinkLinkButtonProps) {
  return (
    <div className="flex h-8 items-center justify-end gap-1" data-row-actions>
      <Button
        aria-label={ariaLabel}
        className="gap-1"
        onClick={onUnlink}
        size="sm"
        type="button"
        variant="ghost"
      >
        <Unlink aria-hidden className="size-3" />
        {label}
      </Button>
    </div>
  );
}
