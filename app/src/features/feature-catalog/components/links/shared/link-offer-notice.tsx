import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import type { LinkOffer } from '../../../utils/feature-links';

type LinkOfferNoticeProps = {
  /** The sentence of a session that may link and may not read what it would link. */
  needsScopeText: string;
  /** The sentence of a read that failed, beside the button that reads again. */
  failedText: string;
  offer: LinkOffer;
  onRetry: () => void;
};

/**
 * What stands in the toolbar of a card in place of the button that links when it is not offered
 * for a reason a person can act on: one muted sentence that linking needs the right to read what
 * it would link, or that it could not be read, with a way to ask again. Nothing otherwise.
 */
export function LinkOfferNotice({
  failedText,
  needsScopeText,
  offer,
  onRetry,
}: LinkOfferNoticeProps) {
  const { t } = useTranslation();

  if (offer === 'needsScope') {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        {needsScopeText}
      </p>
    );
  }
  if (offer === 'failed') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-muted-foreground" role="status">
          {failedText}
        </p>
        <Button onClick={onRetry} size="sm" type="button" variant="outline">
          {t('Common.retry')}
        </Button>
      </div>
    );
  }

  return null;
}
