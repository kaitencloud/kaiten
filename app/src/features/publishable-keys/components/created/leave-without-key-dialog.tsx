import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

type LeaveWithoutKeyDialogProps = {
  /** The request that issues the key is on its way: no key is shown yet. */
  issuing: boolean;
  onLeave: () => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  /**
   * What the dialog beneath holds, which takes the focus when the question closes: on the
   * field in error when there is one, else on its first control, the key's field or the
   * form's. The control the question was asked from may be disabled by then, or gone.
   */
  returnFocus: RefObject<HTMLElement | null>;
};

/**
 * Asked before the dialog that issues a key is left while the key is being issued or was
 * not copied, by Escape, a click outside, the close button, Cancel or the browser's Back:
 * the API keeps only a digest, so leaving is losing the key for good, and a gesture made by
 * accident must not do that. The other answer stays in the dialog, whose Done button closes
 * without asking.
 */
export function LeaveWithoutKeyDialog({
  issuing,
  onLeave,
  onOpenChange,
  open,
  returnFocus,
}: LeaveWithoutKeyDialogProps) {
  const { t } = useTranslation();
  const base = issuing
    ? 'Pages.Integrations.PublishableKeys.Create.Issuing.Leave'
    : 'Pages.Integrations.PublishableKeys.Create.Created.Leave';

  return (
    // Above the dialog it was asked from, as the discard confirmation of the form dialogs is.
    <AlertDialog onOpenChange={onOpenChange} open={open}>
      <AlertDialogContent
        className="z-100"
        // A refusal closes the question too: its alert has taken the focus already, and one
        // about a field is announced by the focus on that field.
        finalFocus={() => {
          const beneath = returnFocus.current;
          if (beneath?.contains(document.activeElement)) {
            return false;
          }

          return (
            beneath?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
            beneath
          );
        }}
        size="sm"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{t(`${base}.title`)}</AlertDialogTitle>
          <AlertDialogDescription>
            {t(`${base}.description`)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="created-key-stay" variant="outline">
            {t(`${base}.stay`)}
          </AlertDialogCancel>
          <AlertDialogAction
            data-testid="created-key-leave"
            onClick={onLeave}
            variant="destructive"
          >
            {t(`${base}.leave`)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
