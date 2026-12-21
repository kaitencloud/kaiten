import { Plus } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Ref } from 'react';
import { Button } from '@/components/ui/button';
import { TableCard } from '@/functionals/table';

type LinksCardHeaderProps = {
  description: string;
  /** The icon of what the card lists, from the data model. */
  Icon: LucideIcon;
  /** Opens the dialog that links, when the session may and there is something to link. */
  onLink: (() => void) | null;
  linkButtonRef?: Ref<HTMLButtonElement>;
  linkLabel: string;
  title: string;
};

/**
 * The header of a card of a Feature's links: the icon, the title and the description of what it
 * lists, and the button that links, which only a session that may link is offered.
 */
export function LinksCardHeader({
  description,
  Icon,
  linkButtonRef,
  linkLabel,
  onLink,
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
      {onLink ? (
        <TableCard.HeaderActions>
          <Button onClick={onLink} ref={linkButtonRef} size="sm" type="button">
            <Plus aria-hidden className="size-4" />
            {linkLabel}
          </Button>
        </TableCard.HeaderActions>
      ) : null}
    </TableCard.Header>
  );
}
