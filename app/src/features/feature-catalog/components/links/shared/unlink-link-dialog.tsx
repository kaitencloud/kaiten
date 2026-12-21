import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { ProblemAlert } from '@/domains/billing';
import { useSingleFlight } from '@/hooks/use-single-flight';

type UnlinkLinkDialogProps = {
  /** The control that takes the focus once the link is gone, since the row that held it is gone too. */
  focusAfterUnlink: () => HTMLElement | null;
  onClose: () => void;
  /** The texts of the confirmation, in the language it is read in. */
  texts: {
    confirm: string;
    description: string;
    title: string;
    unlinked: string;
  };
  /** Ends the link: it rejects with the refusal of the API. */
  unlink: () => Promise<unknown>;
};

/**
 * Asks before a link is ended: it stays in the history of the Feature. A refusal is read here,
 * where it was asked for, and the dialog stays open; a link someone unlinked first is refused as
 * not linked, and the card shows it gone behind the dialog. Once the link is ended the focus goes
 * to the control the card names, for the button that opened the dialog went with its row; a
 * dialog that is cancelled gives it back to that button.
 */
export function UnlinkLinkDialog({
  focusAfterUnlink,
  onClose,
  texts,
  unlink,
}: UnlinkLinkDialogProps) {
  const { t } = useTranslation();
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const unlinked = useRef(false);

  async function confirm() {
    setError(null);
    setPending(true);
    try {
      await unlink();
      toast.success(texts.unlinked);
      unlinked.current = true;
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setPending(false);
    }
  }

  const send = useSingleFlight(confirm);

  return (
    <AlertDialog onOpenChange={(open) => !open && onClose()} open>
      <AlertDialogContent
        finalFocus={() =>
          (unlinked.current ? focusAfterUnlink() : null) ?? true
        }
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{texts.title}</AlertDialogTitle>
          <AlertDialogDescription>{texts.description}</AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          <ProblemAlert error={error} onRetry={() => void send()} />
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel variant="outline">
            {t('Common.cancel')}
          </AlertDialogCancel>
          {/* Not an AlertDialogAction: that one closes the dialog, and a refusal has
              to be read where it was asked for. */}
          <Button
            disabled={pending}
            onClick={() => void send()}
            type="button"
            variant="destructive"
          >
            {texts.confirm}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
