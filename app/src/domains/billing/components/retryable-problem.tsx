import { RefreshCw } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { type BillingProblemKind, handleBillingProblem } from '../logic';
import { ProblemAlert } from './problem-alert';

type RetryableProblemProps = Omit<ComponentProps<'div'>, 'children'> & {
  /**
   * The alert of a screen that words its own: the one of the billing domain, which speaks of
   * billing, is the default.
   */
  alert?: ReactNode;
  /** What a read threw. */
  error: unknown;
  /** Reads again. */
  onRetry: () => void;
  /**
   * Whether asking again can get another answer. Billing's reading of the error says it by
   * default: not for a missing scope, nor for a period whose usage is no longer kept.
   */
  retryable?: boolean;
};

// Asking again gets the same answer from these.
const FINAL_KINDS: ReadonlyArray<BillingProblemKind> = [
  'missing-scope',
  'outside-retention',
];

/**
 * Why a screen could not read what it shows, in the API's own words, with a way
 * to ask again. Asking again gets the same answer from a session that lacks the
 * scope, so a banner that names it comes without the button, and so does the
 * refusal of a period whose usage is no longer kept: it only ever recedes.
 * Reading changes nothing, so a retry never needs a warning. A screen that is
 * not billing's gives its own `alert`, and `retryable` when it knows better.
 */
export function RetryableProblem({
  alert,
  className,
  error,
  onRetry,
  retryable,
  ...props
}: RetryableProblemProps) {
  const { t } = useTranslation();
  const offersRetry =
    retryable ?? !FINAL_KINDS.includes(handleBillingProblem(error).kind);

  return (
    <div className={cn('space-y-3', className)} {...props}>
      {alert ?? <ProblemAlert error={error} reading />}
      {offersRetry ? (
        <Button onClick={onRetry} type="button" variant="outline">
          <RefreshCw />
          {t('Common.retry')}
        </Button>
      ) : null}
    </div>
  );
}
