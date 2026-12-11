import type { LucideIcon } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

export type ViewSwitchView<T extends string = string> = {
  id: T;
  /** The icon of the view, a Lucide icon. */
  icon: LucideIcon;
  label: string;
};

type ViewSwitchProps<T extends string> = {
  className?: string;
  /**
   * What the group of buttons is called, to assistive technology: "Customers view". It also
   * says which switch is meant when the page draws it again after a view is chosen (see below).
   */
  label: string;
  /** Called with the view pressed, whether or not it is the current one. */
  onChange: (view: T) => void;
  /** The current view. */
  value: T;
  views: readonly ViewSwitchView<T>[];
};

// The label of the switch a person has just pressed, until the page has drawn the view.
// A page that draws a view with a toolbar of its own draws the switch again in each of
// them, so the button that was pressed is gone with the old view: the new switch takes
// the focus back, so that a keyboard goes on from where it was.
let pressed: string | null = null;

/**
 * The switch of the views of one list: a pill of buttons with an icon and a word each,
 * one pressed (`aria-pressed`), drawn in the toolbar's actions, left of the primary
 * button. It is for views of the same data (Table or List, List or Matrix); the sections
 * of an area, which are pages of their own, are tabs (`RouteTabs`).
 *
 * The page owns the current view, usually in the address (`?view=`): this draws it and
 * says which one was pressed.
 */
export function ViewSwitch<T extends string>({
  className,
  label,
  onChange,
  value,
  views,
}: ViewSwitchProps<T>) {
  const group = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (pressed === label) {
      group.current
        ?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
        ?.focus();
    }
  }, [label]);
  // After the first draw of a view, whatever the focus was given to: a page that keeps
  // the same switch across its views is drawn again with the new view, and has no focus
  // to take back.
  useEffect(() => {
    if (pressed === label) {
      pressed = null;
    }
  });

  return (
    <div
      aria-label={label}
      className={cn(
        'bg-muted inline-flex h-10 shrink-0 items-center rounded-xl border border-border/70 p-1',
        className,
      )}
      ref={group}
      role="group"
    >
      {views.map((view) => {
        const Icon = view.icon;
        const current = view.id === value;

        return (
          <button
            aria-pressed={current}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors',
              current
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
            key={view.id}
            onClick={() => {
              pressed = label;
              // Never left set for a later page to find: a press that draws nothing new
              // leaves nothing to restore.
              window.setTimeout(() => {
                if (pressed === label) {
                  pressed = null;
                }
              }, 1000);
              onChange(view.id);
            }}
            type="button"
          >
            <Icon aria-hidden className="size-4" />
            {view.label}
          </button>
        );
      })}
    </div>
  );
}
