import { Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ProblemAlert } from '../problem-alert';

/** What the footer reads of an infinite query: the next page, and why it could not be read. */
type PagedQuery = {
  error: unknown;
  fetchNextPage: () => unknown;
  hasNextPage: boolean;
  isFetchNextPageError: boolean;
  isFetchingNextPage: boolean;
};

type LoadMoreFooterProps = {
  loadMoreLabel: string;
  /**
   * What says why the next page could not be read, for a feed whose words are not billing's.
   * The alert of the billing domain is the default.
   */
  problem?: ReactNode;
  query: PagedQuery;
};

/**
 * The foot of a feed the server pages, as the notifications feed draws its own: a
 * centred "Load more" under the rows, while there are more to read, which reads the
 * next page with the same filters. The rows already read stay where they are; a
 * refusal of the next page is shown above the button, under the rows, and the
 * button stays so that it can be asked again. While a page is on the way the
 * button reads as disabled and does not read another, and keeps the focus, so
 * that a keyboard stays where it was in the feed. It never says how many rows
 * were read: the API does not say how many there are, and a count of a page
 * reads as one of the list.
 */
export function LoadMoreFooter({
  loadMoreLabel,
  problem,
  query,
}: LoadMoreFooterProps) {
  return (
    <>
      {query.isFetchNextPageError
        ? (problem ?? <ProblemAlert error={query.error} />)
        : null}
      {query.hasNextPage ? (
        <div className="flex justify-center py-3">
          <Button
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            disabled={query.isFetchingNextPage}
            focusableWhenDisabled
            onClick={() => void query.fetchNextPage()}
            size="sm"
            type="button"
            variant="outline"
          >
            {query.isFetchingNextPage ? (
              <Loader2 aria-hidden className="animate-spin" />
            ) : null}
            {loadMoreLabel}
          </Button>
        </div>
      ) : null}
    </>
  );
}
