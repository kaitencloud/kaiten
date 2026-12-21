import { useEffect } from 'react';

type UseCommitOnDismissOptions<TValue> = {
  setDismissHandler: (handler: (() => void) | null) => void;
  draft: TValue;
  /** Only a changed and valid draft is kept; any other is dropped. */
  canCommit: boolean;
  onCommit: (value: TValue) => void;
};

/**
 * A click outside an editor that holds a draft keeps a valid change, as a
 * title keeps it on blur. Registered with the popover while the editor is
 * mounted.
 */
export function useCommitOnDismiss<TValue>({
  setDismissHandler,
  draft,
  canCommit,
  onCommit,
}: UseCommitOnDismissOptions<TValue>) {
  useEffect(() => {
    setDismissHandler(() => {
      if (canCommit) {
        onCommit(draft);
      }
    });
    return () => setDismissHandler(null);
  }, [canCommit, draft, onCommit, setDismissHandler]);
}
