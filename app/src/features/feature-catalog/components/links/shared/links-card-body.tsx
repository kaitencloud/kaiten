import type { LucideIcon } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ListEmptyState } from '@/domains/billing';
import { ReadProblem } from '@/domains/feature-catalog';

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
  isEmpty: boolean;
  /** The router's link to the dialog that links, the header's own: the same address and text. */
  opener: ReactElement | null;
  onRetry: () => void;
  problem: { testId: string; titleKey: string };
  /** The reading of the links: what the card has to say before it has rows. */
  reading: { error: unknown; isError: boolean; isPending: boolean };
  /** What a screen reader hears while the links are read. */
  loadingLabel: string;
};

/**
 * What a card of links holds under its toolbar: a skeleton while the links are read, the refusal
 * of the read with a way to ask again, the empty state (which invites a session that may link to
 * do it), or the table.
 */
export function LinksCardBody({
  children,
  empty,
  isEmpty,
  loadingLabel,
  opener,
  onRetry,
  problem,
  reading,
}: LinksCardBodyProps) {
  let body: ReactNode;

  if (reading.isPending) {
    body = (
      <Skeleton
        aria-busy="true"
        aria-label={loadingLabel}
        className="h-32 w-full"
        role="status"
      />
    );
  } else if (reading.isError) {
    body = (
      <ReadProblem
        error={reading.error}
        onRetry={onRetry}
        testId={problem.testId}
        titleKey={problem.titleKey}
      />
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
