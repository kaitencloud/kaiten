import { Plus } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactElement, RefCallback } from 'react';
import { Button } from '@/components/ui/button';
import { TableCard } from '@/functionals/table';

type LinksCardHeaderProps = {
  description: string;
  /** The icon of what the card lists, from the data model. */
  Icon: LucideIcon;
  /**
   * The router's link to the dialog that links, when the session may and there is something to
   * link. It has no text of its own: `linkLabel` is what it reads.
   */
  opener: ReactElement | null;
  /** Given the element of that link, which `Button` types as a button and draws as an anchor. */
  linkRef?: RefCallback<HTMLElement>;
  linkLabel: string;
  title: string;
};

/**
 * The header of a card of a Feature's links: the icon, the title and the description of what it
 * lists, and the link to the dialog that links, which only a session that may link is offered.
 */
export function LinksCardHeader({
  description,
  Icon,
  linkLabel,
  linkRef,
  opener,
  title,
}: LinksCardHeaderProps) {
  return (
    <TableCard.Header>
      <TableCard.HeaderLeading>
        <TableCard.HeaderIcon>
          <Icon />
        </TableCard.HeaderIcon>
        <TableCard.HeaderHeading>
          <TableCard.HeaderTitle>{title}</TableCard.HeaderTitle>
          <TableCard.HeaderSubtitle>{description}</TableCard.HeaderSubtitle>
        </TableCard.HeaderHeading>
      </TableCard.HeaderLeading>
      {opener ? (
        <TableCard.HeaderActions>
          <Button
            nativeButton={false}
            ref={linkRef}
            render={opener}
            role="link"
            size="sm"
          >
            <Plus aria-hidden className="size-4" />
            {linkLabel}
          </Button>
        </TableCard.HeaderActions>
      ) : null}
    </TableCard.Header>
  );
}
