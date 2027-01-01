import { Button } from '@/components/ui/button';
import React, { useId } from 'react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

type TableActionButtonProps = Omit<
  React.ComponentProps<typeof Button>,
  'size' | 'variant'
> & {
  /**
   * What the tooltip says, and what names the button for a screen reader unless it has an
   * `aria-label` of its own: a button whose tooltip is a reason, not an action, is given one.
   * Then the same words are the button's accessible description, since the tooltip is not tied
   * to its trigger.
   */
  tooltip: string;
  asChild?: boolean;
};

export function TableActionButton({
  'aria-describedby': describedBy,
  'aria-label': ariaLabel,
  className,
  tooltip,
  asChild,
  children,
  disabled,
  ref,
  ...props
}: TableActionButtonProps) {
  const descriptionId = useId();
  // The tooltip is a popup that Base UI does not tie to the button: when it is not the name, a
  // screen reader would never hear it. The same words are kept beside the button, out of sight,
  // to be its description.
  const description = ariaLabel ? (
    <span className="sr-only" id={descriptionId}>
      {tooltip}
    </span>
  ) : null;
  const button = (
    <Button
      {...props}
      ref={ref}
      aria-describedby={
        [describedBy, ariaLabel ? descriptionId : undefined]
          .filter(Boolean)
          .join(' ') || undefined
      }
      aria-label={ariaLabel || tooltip}
      disabled={disabled}
      className={cn(className, 'h-8 w-8 p-0')}
      variant="ghost"
      nativeButton={props.nativeButton ?? !asChild}
      role={props.role ?? (asChild ? 'link' : undefined)}
      render={
        asChild
          ? (React.Children.only(children) as React.ReactElement)
          : props.render
      }
      onClick={(e) => {
        e.stopPropagation();
        if (!asChild) {
          props.onClick?.(e);
        }
      }}
    >
      {asChild ? undefined : children}
    </Button>
  );

  return (
    <TooltipProvider>
      {/* Not after the button: the last button of a row would stop being the last child, and `space-x-2` would give it a margin. */}
      {disabled ? null : description}
      <Tooltip>
        <TooltipTrigger
          render={
            disabled ? (
              <span className="inline-flex" tabIndex={0}>
                {button}
                {description}
              </span>
            ) : (
              button
            )
          }
        />
        <TooltipContent className="max-w-64 whitespace-pre-line">
          {tooltip}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

TableActionButton.displayName = 'TableActionButton';
