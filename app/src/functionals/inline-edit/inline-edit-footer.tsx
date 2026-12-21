import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type InlineEditFooterProps = {
  /** Muted text on the left: a keyboard hint, or what the draft amounts to. */
  hint?: ReactNode;
  submitLabel: string;
  canSubmit: boolean;
  onSubmit: () => void;
  onCancel: () => void;
  className?: string;
};

/** The Cancel and Save row of an editor that holds a draft. */
export function InlineEditFooter({
  hint,
  submitLabel,
  canSubmit,
  onSubmit,
  onCancel,
  className,
}: InlineEditFooterProps) {
  const { t } = useTranslation();

  return (
    <div className={cn('flex items-center justify-between gap-2', className)}>
      <span className="text-xs text-muted-foreground tabular-nums">{hint}</span>
      <div className="flex gap-1.5">
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          {t('Common.cancel')}
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={onSubmit}
          disabled={!canSubmit}
        >
          {submitLabel}
        </Button>
      </div>
    </div>
  );
}
