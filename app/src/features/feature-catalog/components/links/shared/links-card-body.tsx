import { type LucideIcon, RefreshCw } from 'lucide-react';
import { type ReactElement, type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ListEmptyState } from '@/domains/billing';
import { isRefusedRead, ReadProblemAlert } from '@/domains/feature-catalog';
import { useRetryInPlace } from './use-retry-in-place';

type LinksCardBodyProps = {
  /** The table of the links: drawn when the links are read and there is one. */
  children: ReactNode;
  /** The empty state: what it says, and the icon of what the card lists. */
  empty: {
    description: string;
    /** Said to a session that may link, which is invited to. */
    descriptionWriter: string;
    Icon: LucideIcon;
    linkLabel: string;
    testId: string;
    title: string;
  };
  /** The control of the card that takes the focus once the button that read again is gone. */
  focusAfterRetry: () => HTMLElement | null;
  isEmpty: boolean;
  /** The router's link to the dialog that links, the header's own: the same address and text. */
  opener: ReactElement | null;
  onRetry: () => void;
  problem: { testId: string; titleKey: string };
  /** The reading of the links: what the card has to say before it has rows. */
  reading: {
    error: unknown;
    isError: boolean;
    isPending: boolean;
    /** The rows are those of the other read of the links, shown while this one is on its way. */
    isPlaceholderData: boolean;
  };
  /** What a screen reader hears while the links are read. */
  loadingLabel: string;
};

/**
 * What a card of links holds under its toolbar: a skeleton while the links are read, the refusal
 * of the read with a way to ask again, the empty state (which invites a session that may link to
 * do it), or the table. Asking again keeps the refusal and its button until the read answers
 * (`useRetryInPlace`), even when the other read of the links has rows to show meanwhile. A
 * screen reader hears that the links are read while they are, and the refusal again when the
 * read fails again. A session that was refused (403) is offered no button.
 */
export function LinksCardBody({
  children,
  empty,
  focusAfterRetry,
  isEmpty,
  loadingLabel,
  opener,
  onRetry,
  problem,
  reading,
}: LinksCardBodyProps) {
  const { t } = useTranslation();
  // The read asked again forgets why the last one failed: it is kept to be shown meanwhile.
  const [askedError, setAskedError] = useState<unknown>(null);
  const retry = useRetryInPlace({
    failed: reading.isError,
    focusAfterRetry,
    onRetry: () => {
      setAskedError(reading.error);
      onRetry();
    },
    reading: reading.isPending || reading.isPlaceholderData,
  });
  const error = retry.retrying ? askedError : reading.error;
  let body: ReactNode;

  if (reading.isPending && !retry.retrying) {
    body = (
      <Skeleton
        aria-busy="true"
        aria-label={loadingLabel}
        className="h-32 w-full"
        role="status"
      />
    );
  } else if (retry.showsFailure) {
    body = (
      // `relative` keeps the hidden status, positioned absolutely, inside this block.
      <div className="relative space-y-3" data-testid={problem.testId}>
        {/* There before it has text: a live region that arrives with it may stay silent. */}
        <span className="sr-only" role="status">
          {retry.retrying ? loadingLabel : null}
        </span>
        <ReadProblemAlert
          key={retry.answered}
          error={error}
          titleKey={problem.titleKey}
        />
        {isRefusedRead(error) ? null : (
          <Button {...retry.buttonProps} variant="outline">
            <RefreshCw />
            {t('Common.retry')}
          </Button>
        )}
      </div>
    );
  } else if (isEmpty) {
    body = (
      <ListEmptyState
        className="py-10"
        description={opener ? empty.descriptionWriter : empty.description}
        icon={empty.Icon}
        testId={empty.testId}
        title={empty.title}
      >
        {opener ? (
          <Button
            nativeButton={false}
            render={opener}
            role="link"
            size="sm"
            variant="outline"
          >
            {empty.linkLabel}
          </Button>
        ) : null}
      </ListEmptyState>
    );
  } else {
    return children;
  }

  // The skeleton, the refusal and the empty state sit in the card's margins, as a table's rows
  // sit edge to edge.
  return <div className="px-6 pb-2">{body}</div>;
}
