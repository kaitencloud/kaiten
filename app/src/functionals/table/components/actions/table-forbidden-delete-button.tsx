import { Trash } from 'lucide-react';
import { TableActionButton } from './table-action-button';

type TableForbiddenDeleteButtonProps = {
  /**
   * What names the button for a screen reader, when the message does not: a row that says why
   * it cannot be deleted still names the delete of its own record, and the message is then
   * what describes the button.
   */
  label?: string;
  message: string;
};

export const TableForbiddenDeleteButton = ({
  label,
  message,
}: TableForbiddenDeleteButtonProps) => (
  <TableActionButton
    aria-label={label}
    tooltip={message}
    disabled
    onClick={(e) => {
      e.stopPropagation();
    }}
  >
    <Trash size={16} />
  </TableActionButton>
);
