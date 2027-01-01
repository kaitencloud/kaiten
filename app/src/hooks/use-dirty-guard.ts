import { useBlocker } from '@tanstack/react-router';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/** The part of a location a guard compares: its path and its search. */
export type GuardedLocation = { pathname: string; search: unknown };

/** Whether a navigation drops what the guard keeps, given where it goes. */
export type DropsGuardedState = (
  current: GuardedLocation,
  next: GuardedLocation,
) => boolean;

/** The default: what is kept lives on the page, and only another page drops it. */
export const leavesPage: DropsGuardedState = (current, next) =>
  current.pathname !== next.pathname;

type DirtyGuardOptions = {
  /**
   * Which navigations drop the unsent changes. A change of the search that
   * keeps them (a filter, a search box) must answer false, or every keystroke
   * would ask. Defaults to `leavesPage`.
   */
  drops?: DropsGuardedState;
};

/**
 * Keeps changes that are not sent yet from being dropped without a word.
 *
 * - A click on the page that would drop them (another cell, a tab, a close
 *   button, a "Discard") goes through `run`: it is held until the person
 *   confirms.
 * - Any other navigation that would drop them (the browser's Back and Forward,
 *   a link of the side navigation, a breadcrumb) is stopped by the router's
 *   blocker, and asks the same question. `drops` says which do.
 * - Closing or reloading the tab asks the browser's own question
 *   (`beforeunload`), the only one a page may ask there.
 *
 * The owner says when there are changes (`setDirty`) and draws the question
 * while `asking` is true, with `confirm` and `cancel` as its two answers.
 * `confirm` takes one way out: the navigation the blocker stopped when there is
 * one (a Back has already moved the browser), and the held click otherwise.
 * `cancel` acts on what is held when it is called, so the answer of a request
 * may call the one of an earlier render.
 */
export function useDirtyGuard({ drops = leavesPage }: DirtyGuardOptions = {}) {
  const [dirty, setDirtyState] = useState(false);
  const [held, setHeld] = useState<(() => void) | null>(null);
  // Read by the blocker when a navigation starts, which may be in the same
  // tick as the confirmation that allowed it: refs, not state.
  const dirtyRef = useRef(false);
  const allowed = useRef(false);
  // Read by the blocker too; the owner's rule is usually a stable function.
  const dropsRef = useRef(drops);
  useLayoutEffect(() => {
    dropsRef.current = drops;
  }, [drops]);

  const setDirty = useCallback((value: boolean) => {
    dirtyRef.current = value;
    if (value) {
      allowed.current = false;
    }
    setDirtyState(value);
  }, []);

  const blocker = useBlocker({
    enableBeforeUnload: () => dirtyRef.current,
    shouldBlockFn: ({ current, next }) =>
      dirtyRef.current && !allowed.current && dropsRef.current(current, next),
    withResolver: true,
  });
  // Written with the drawing, not after it: `cancel` may be called as soon as
  // the question is on screen.
  const blockerRef = useRef(blocker);
  useLayoutEffect(() => {
    blockerRef.current = blocker;
  }, [blocker]);

  const run = useCallback(
    (action: () => void) => {
      if (dirty) {
        setHeld(() => action);
      } else {
        action();
      }
    },
    [dirty],
  );
  /** Runs what drops the changes without asking: a form's own Cancel. */
  const discard = useCallback(
    (action: () => void) => {
      allowed.current = true;
      setDirty(false);
      action();
    },
    [setDirty],
  );
  const confirm = useCallback(() => {
    if (blocker.status === 'blocked') {
      blocker.proceed();
    } else if (held) {
      allowed.current = true;
      held();
    }
    setDirty(false);
    setHeld(null);
  }, [blocker, held, setDirty]);
  // A new one for each hold: an owner may drop them from an effect.
  const cancel = useCallback(() => {
    if (blockerRef.current.status === 'blocked') {
      blockerRef.current.reset();
    }
    setHeld(null);
  }, [blocker]);

  return {
    asking: held !== null || blocker.status === 'blocked',
    cancel,
    confirm,
    discard,
    run,
    setDirty,
  };
}
