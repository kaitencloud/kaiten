import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import type { LinkOffer } from '../../../utils/feature-links';
import { useRetryInPlace } from './use-retry-in-place';

type LinkOfferNoticeProps = {
  /** The sentence of a session that may link and may not read what it would link. */
  needsScopeText: string;
  /** The sentence of a read that failed, beside the button that reads again. */
  failedText: string;
  offer: LinkOffer;
  onRetry: () => void;
  /** What would be linked is being read. */
  reading: boolean;
  /** The control of the card that takes the focus once the button that read again is gone. */
  focusAfterRetry: () => HTMLElement | null;
};

/**
 * What stands in the toolbar of a card in place of the button that links when it is not offered
 * for a reason a person can act on: one muted sentence that linking needs the right to read what
 * it would link, or that it could not be read, with a way to ask again. Nothing otherwise.
 *
 * Asking again keeps the sentence and its button until the read answers (`useRetryInPlace`).
 * A read that fails again inserts the sentence anew, as the first failure did.
 */
export function LinkOfferNotice({
  failedText,
  focusAfterRetry,
  needsScopeText,
  offer,
  onRetry,
  reading,
}: LinkOfferNoticeProps) {
  const { t } = useTranslation();
  const retry = useRetryInPlace({
    failed: offer === 'failed',
    focusAfterRetry,
    onRetry,
    reading,
  });

  if (offer === 'needsScope') {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        {needsScopeText}
      </p>
    );
  }
  if (retry.showsFailure) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p
          key={retry.answered}
          className="text-sm text-muted-foreground"
          role="status"
        >
          {failedText}
        </p>
        <Button {...retry.buttonProps} size="sm" variant="outline">
          {t('Common.retry')}
        </Button>
      </div>
    );
  }

  return null;
}
