import { Ellipsis, type LucideIcon, Trash2 } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { usePageActionsSlot } from './page-actions-slot';

/**
 * What an action asks before it runs, in the words its button's own
 * confirmation uses. A destructive action's dialog is drawn as
 * `DeleteConfirmationDialog` draws one; another (Publish) confirms in the
 * default tone.
 */
export type PageMenuActionConfirm = {
  title: string;
  description: ReactNode;
  cancelLabel: string;
  confirmLabel: string;
};

export type PageMenuAction = {
  id: string;
  label: ReactNode;
  icon?: LucideIcon;
  /** Drawn in the destructive tone (Delete, Disconnect, Void). */
  destructive?: boolean;
  disabled?: boolean;
  /** A line under the label: why the action is disabled, for instance. */
  hint?: ReactNode;
  /** Asked in a confirmation dialog of the menu's own before `onSelect` runs. */
  confirm?: PageMenuActionConfirm;
  /**
   * Runs once the menu has closed and given the focus back to its button,
   * so that a dialog it opens keeps the focus.
   */
  onSelect: () => void;
};

type PageActionsMenuProps = {
  actions: readonly PageMenuAction[];
  className?: string;
};

/**
 * The actions of a page's header behind one "⋯" button, on a screen narrower
 * than `md` (768 px), where the buttons took a line of their own under the
 * title. The button goes to the right of the app's top bar, in the slot the
 * shell keeps there (`PageActionsSlot`), so it is always in the same place,
 * whatever the title and its badges take; the page hides its `Page.Actions`
 * below `md` (`className="max-md:hidden"`). From `md` it is gone and the
 * buttons are back. Without a slot (a story, a test) it renders where it is.
 *
 * Renders nothing when there is no action.
 */
export function PageActionsMenu({ actions, className }: PageActionsMenuProps) {
  const { t } = useTranslation();
  const triggerRef = useRef<HTMLButtonElement>(null);
  // What was chosen runs once the menu has finished closing: run at once,
  // a dialog it opens would lose the focus to the menu's button, which the
  // menu gives it back on its way out.
  const chosen = useRef<PageMenuAction | null>(null);
  // The action being confirmed stays set while its dialog closes, so the
  // dialog plays its exit and gives the focus back to the menu's button.
  const [confirming, setConfirming] = useState<PageMenuAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const slot = usePageActionsSlot();
  const inSlot = (node: ReactNode) => (slot ? createPortal(node, slot) : node);

  if (actions.length === 0) {
    return null;
  }

  const label = t('Functionals.Page.actionsMenu');

  return (
    <>
      {inSlot(
        <DropdownMenu
          onOpenChangeComplete={(open) => {
            const action = chosen.current;
            if (open || !action) return;
            chosen.current = null;
            if (action.confirm) {
              setConfirming(action);
              setConfirmOpen(true);
              return;
            }
            action.onSelect();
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
                data-slot="page-actions-menu"
                className={cn('text-muted-foreground md:hidden', className)}
              >
                <Ellipsis className="size-5" aria-hidden />
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-56">
            {actions.map(
              ({
                id,
                label,
                icon: Icon,
                destructive,
                disabled,
                hint,
                ...action
              }) => (
                <DropdownMenuItem
                  key={id}
                  variant={destructive ? 'destructive' : 'default'}
                  disabled={disabled}
                  onClick={() => {
                    chosen.current = {
                      id,
                      label,
                      destructive,
                      disabled,
                      hint,
                      ...action,
                    };
                  }}
                  className={hint ? 'items-start' : undefined}
                >
                  {Icon ? (
                    <Icon aria-hidden className={hint ? 'mt-0.5' : undefined} />
                  ) : null}
                  {hint ? (
                    <span className="flex min-w-0 flex-col">
                      <span>{label}</span>
                      <span className="text-xs text-muted-foreground">
                        {hint}
                      </span>
                    </span>
                  ) : (
                    label
                  )}
                </DropdownMenuItem>
              ),
            )}
          </DropdownMenuContent>
        </DropdownMenu>,
      )}
      {confirming?.confirm ? (
        <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <AlertDialogContent size="sm" finalFocus={triggerRef}>
            <AlertDialogHeader className="w-full min-w-0">
              {confirming.destructive ? (
                <AlertDialogMedia className="bg-destructive-subtle text-destructive-subtle-foreground">
                  {confirming.icon ? <confirming.icon /> : <Trash2 />}
                </AlertDialogMedia>
              ) : null}
              <AlertDialogTitle>{confirming.confirm.title}</AlertDialogTitle>
              <AlertDialogDescription className="w-full min-w-0 max-w-full whitespace-normal wrap-anywhere">
                {confirming.confirm.description}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel variant="outline">
                {confirming.confirm.cancelLabel}
              </AlertDialogCancel>
              <AlertDialogClose
                render={
                  <AlertDialogAction
                    variant={confirming.destructive ? 'destructive' : 'default'}
                    onClick={confirming.onSelect}
                  >
                    {confirming.confirm.confirmLabel}
                  </AlertDialogAction>
                }
              />
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </>
  );
}
