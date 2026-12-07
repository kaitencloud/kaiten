import { useNavigate } from '@tanstack/react-router';
import { Ellipsis, Pencil, Trash } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DeleteConfirmationDialog } from '@/components/dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

type InstanceDetailActionsMenuProps = {
  className?: string;
  instanceId: string;
  instanceName: string;
  mayUpdate: boolean;
  mayDelete: boolean;
  isDeleting: boolean;
  onDelete: () => Promise<void>;
};

/**
 * Edit and Delete of an instance, in a menu behind one button, for a phone:
 * the two buttons took a line of their own under the title. Delete asks for
 * confirmation as the button does.
 */
export function InstanceDetailActionsMenu({
  className,
  instanceId,
  instanceName,
  mayUpdate,
  mayDelete,
  isDeleting,
  onDelete,
}: InstanceDetailActionsMenuProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // The menu item that opened the confirmation is gone when it closes: the
  // focus goes back to the menu's button.
  const triggerRef = useRef<HTMLButtonElement>(null);
  // What was chosen runs once the menu has closed and given the focus back
  // to its button: run at once, the dialog it opens would lose the focus to
  // that button, behind its own backdrop.
  const chosen = useRef<'edit' | 'delete' | null>(null);

  if (!mayUpdate && !mayDelete) {
    return null;
  }

  const label = t('Pages.Customers.Instances.Detail.actionsMenu');

  return (
    <>
      <DropdownMenu
        onOpenChangeComplete={(open) => {
          const action = chosen.current;
          if (open || !action) return;
          chosen.current = null;
          if (action === 'delete') {
            setConfirmingDelete(true);
            return;
          }
          void navigate({
            to: '/customers/instances/$instanceSlug',
            params: { instanceSlug: instanceId },
            search: { mode: 'configure' },
          });
        }}
      >
        <DropdownMenuTrigger
          render={
            <Button
              ref={triggerRef}
              type="button"
              variant="ghost"
              size="icon"
              aria-label={label}
              title={label}
              className={cn('text-muted-foreground', className)}
            >
              <Ellipsis className="size-5" aria-hidden />
            </Button>
          }
        />
        <DropdownMenuContent align="end" className="w-44">
          {mayUpdate ? (
            <DropdownMenuItem
              onClick={() => {
                chosen.current = 'edit';
              }}
            >
              <Pencil aria-hidden />
              {t('Common.edit')}
            </DropdownMenuItem>
          ) : null}
          {mayDelete ? (
            <DropdownMenuItem
              variant="destructive"
              disabled={isDeleting}
              onClick={() => {
                chosen.current = 'delete';
              }}
            >
              <Trash aria-hidden />
              {t('Common.delete')}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {mayDelete ? (
        <DeleteConfirmationDialog
          open={confirmingDelete}
          onOpenChange={setConfirmingDelete}
          finalFocus={triggerRef}
          title={t('Pages.Customers.Instances.confirmDeleteTitle')}
          description={t('Pages.Customers.Instances.confirmDeleteDescription', {
            name: instanceName,
          })}
          cancelLabel={t('Common.cancel')}
          confirmLabel={t('Common.confirm')}
          onConfirm={() => void onDelete()}
        />
      ) : null}
    </>
  );
}
