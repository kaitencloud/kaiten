import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getApiErrorMessage } from '@/lib/errors';

export type InlineEditPhase = 'idle' | 'saving' | 'saved';

const SAVED_FEEDBACK_MS = 1400;

type UseInlineEditStateOptions<TValue> = {
  value: TValue;
  onSave: (next: TValue, previous: TValue) => Promise<void>;
  isEqual: (a: TValue, b: TValue) => boolean;
  disabled: boolean;
  /** Names the field in the toast that confirms a save. */
  fieldLabel: string;
  /** Offers to put the previous value back from that toast. */
  undoable: boolean;
};

/**
 * Open state and save cycle of an inline editor. A save closes the popover at
 * once and shows the new value with a spinner until `onSave` settles, then a
 * check for a moment and a toast that offers to put the previous value back. A
 * value applies at the first click, so it is confirmed afterwards, as the
 * status of an instance is. A rejected save shows the API's reason and puts
 * the previous value back, as `EditableTitle` does: the write it calls
 * reports nothing itself.
 */
export function useInlineEditState<TValue>({
  value,
  onSave,
  isEqual,
  disabled,
  fieldLabel,
  undoable,
}: UseInlineEditStateOptions<TValue>) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<InlineEditPhase>('idle');
  const [pending, setPending] = useState<{ value: TValue } | null>(null);
  const dismissHandler = useRef<(() => void) | null>(null);
  // The Undo of a toast runs after the save, once the page has read the saved
  // value again: it must call the `onSave` of that render, whose baseline is the
  // saved value. The one of the render that saved compares the previous value
  // with itself, finds no change, and sends nothing back.
  const latestOnSave = useRef(onSave);
  useEffect(() => {
    latestOnSave.current = onSave;
  }, [onSave]);

  useEffect(() => {
    if (phase !== 'saved') {
      return;
    }
    const timeout = window.setTimeout(
      () => setPhase('idle'),
      SAVED_FEEDBACK_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [phase]);

  const setDismissHandler = useCallback((handler: (() => void) | null) => {
    dismissHandler.current = handler;
  }, []);

  const close = useCallback(() => {
    dismissHandler.current = null;
    setOpen(false);
  }, []);

  // The Undo of the toast saves the previous value the same way, and offers no
  // Undo of its own.
  const save = useCallback(
    (next: TValue, previous: TValue, offerUndo: boolean) => {
      function run(value: TValue, replaced: TValue, withUndo: boolean) {
        setPending({ value });
        setPhase('saving');
        latestOnSave
          .current(value, replaced)
          .then(() => {
            setPhase('saved');
            toast.success(
              t('Functionals.InlineEdit.saved', { field: fieldLabel }),
              {
                action: withUndo
                  ? {
                      label: t('Common.undo'),
                      onClick: () => run(replaced, value, false),
                    }
                  : undefined,
              },
            );
          })
          .catch((error: unknown) => {
            setPhase('idle');
            toast.error(getApiErrorMessage(error));
          })
          .finally(() => setPending(null));
      }

      run(next, previous, offerUndo);
    },
    [fieldLabel, t],
  );

  const commit = useCallback(
    (next: TValue) => {
      close();
      if (!isEqual(next, value)) {
        save(next, value, undoable);
      }
    },
    [close, isEqual, save, undoable, value],
  );

  const isSaving = phase === 'saving';
  const isDisabled = disabled || isSaving;

  return {
    open,
    setOpen,
    phase,
    isSaving,
    isDisabled,
    displayed: pending ? pending.value : value,
    commit,
    close,
    /** What a click outside does: save the draft an editor registered, if any. */
    dismiss: () => dismissHandler.current?.(),
    setDismissHandler,
  };
}
