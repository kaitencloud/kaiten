import { createContext, type PropsWithChildren, use, useState } from 'react';
import { cn } from '@/lib/utils';

// Where the "⋯" of a detail page goes on a phone: a place in the app's top bar
// that the shell lays out, and that the page fills through a portal.
const SlotElementContext = createContext<HTMLElement | null>(null);
const SetSlotElementContext = createContext<
  (element: HTMLElement | null) => void
>(() => {});

/** Wraps the shell, so that the top bar's slot and the pages meet. */
export function PageActionsSlotProvider({ children }: PropsWithChildren) {
  const [element, setElement] = useState<HTMLElement | null>(null);

  return (
    <SetSlotElementContext value={setElement}>
      <SlotElementContext value={element}>{children}</SlotElementContext>
    </SetSlotElementContext>
  );
}

/**
 * The place of a detail page's "⋯" in the top bar, below `md`. Empty (a page
 * with no actions, a list), it takes no room.
 */
export function PageActionsSlot({ className }: { className?: string }) {
  const setElement = use(SetSlotElementContext);

  return (
    <div
      ref={setElement}
      data-slot="page-actions-slot"
      className={cn('flex items-center empty:hidden md:hidden', className)}
    />
  );
}

/** The top bar's slot, when the shell has one. */
export const usePageActionsSlot = () => use(SlotElementContext);
