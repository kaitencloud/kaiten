import { useEffect, useRef, useState } from 'react';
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
import { getApiErrorMessage } from '@/lib/errors';
import { useLinkRefusalSentence } from '../hooks/use-link-refusal-sentence';
import { refusalSaying } from '../logic/feature-link-refusals';

type UnlinkLinkDialogProps = {
  /** The name of the Feature, for a screen that is not its page: a refusal then names it. */
  featureName?: string;
  /**
   * The control of the card that is always there: it takes the focus once the link is gone, since
   * the row that held the button that asked is gone too, and when that button is gone behind the
   * dialog.
   */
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
 * where it was asked for, in the console's words, and the dialog stays open; a link someone
 * unlinked first is refused as not linked, and the card shows it gone behind the dialog. Nothing
 * closes it while the request is out, so that the answer is read where it was asked for; a page
 * left meanwhile takes the dialog with it, and a refusal that comes then is said in a toast. Once
 * the link is ended the focus goes to the control the card names, for the button that opened the
 * dialog went with its row; a dialog that is cancelled gives it back to that button, unless the
 * row went away meanwhile, which a refusal as not linked does.
 */
export function UnlinkLinkDialog({
  featureName,
  focusAfterUnlink,
  onClose,
  texts,
  unlink,
}: UnlinkLinkDialogProps) {
  const { t } = useTranslation();
  const sentenceOf = useLinkRefusalSentence();
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const unlinked = useRef(false);
  // The back button can take the page, and the dialog with it, while the request is out.
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;

    return () => {
      gone.current = true;
    };
  }, []);
  // What had the focus when the dialog opened is the button that asked: it is read while the
  // dialog is drawn for the first time, before the focus moves into it.
  const [opener] = useState(() => document.activeElement);

  async function confirm() {
    setError(null);
    setPending(true);
    try {
      await unlink();
      toast.success(texts.unlinked);
      unlinked.current = true;
      onClose();
    } catch (failure) {
      const sentence = await sentenceOf(failure, undefined, featureName);
      if (gone.current) {
        toast.error(sentence ?? getApiErrorMessage(failure));
      } else {
        setError(refusalSaying(failure, sentence));
      }
    } finally {
      setPending(false);
    }
  }

  const send = useSingleFlight(confirm);

  return (
    <AlertDialog onOpenChange={(open) => !open && !pending && onClose()} open>
      <AlertDialogContent
        finalFocus={() =>
          !unlinked.current && opener?.isConnected && opener !== document.body
            ? true
            : (focusAfterUnlink() ?? true)
        }
      >
        <AlertDialogHeader>
          <AlertDialogTitle className="wrap-anywhere">
            {texts.title}
          </AlertDialogTitle>
          <AlertDialogDescription>{texts.description}</AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          // The sentence can name a Feature in one word with no place to break, which would
          // otherwise widen the dialog past the screen.
          <ProblemAlert
            className="min-w-0 wrap-anywhere"
            error={error}
            onRetry={() => void send()}
          />
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending} variant="outline">
            {t('Common.cancel')}
          </AlertDialogCancel>
          {/* Not an AlertDialogAction: that one closes the dialog, and a refusal has
              to be read where it was asked for. It keeps the focus while the request
              is out. */}
          <Button
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            disabled={pending}
            focusableWhenDisabled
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
