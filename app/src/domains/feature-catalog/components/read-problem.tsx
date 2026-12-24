import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { RetryableProblem } from '@/domains/billing';
import {
  getErrorMessage,
  isApiError,
  isForbiddenError,
  isProblem,
  mapApiError,
} from '@/lib/errors';

const textOf = (value: unknown) =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined;

// A failed read throws an `ApiError` or, from a client that does not wrap it, the problem
// document itself: both say what the API said.
function useProblemText(error: unknown): string {
  const { t } = useTranslation();

  if (isApiError(error)) {
    return getErrorMessage(mapApiError(error, t), t);
  }
  if (isProblem(error)) {
    return (
      textOf(error.detail) ?? textOf(error.title) ?? t('Errors.api.UNKNOWN')
    );
  }

  return error instanceof Error ? error.message : t('Errors.api.UNKNOWN');
}

/** Whether the session was refused a read, so that asking again gets the same answer. */
export const isRefusedRead = (error: unknown) =>
  isForbiddenError(error) || (isProblem(error) && error.status === 403);

type ReadProblemAlertProps = {
  error: unknown;
  /** The text key of what could not be read, as a title: "The timeline could not be read". */
  titleKey: string;
};

/**
 * Why something about Features could not be read, in the API's words and under a title that
 * says what: the alert of the billing domain speaks of billing.
 */
export function ReadProblemAlert({ error, titleKey }: ReadProblemAlertProps) {
  const { t } = useTranslation();
  const text = useProblemText(error);

  return (
    <Alert variant="destructive">
      <TriangleAlert />
      {/* The alert can be narrow, as in the row of a card on a phone: its title wraps. */}
      <AlertTitle className="line-clamp-none">{t(titleKey)}</AlertTitle>
      <AlertDescription>
        <p>{text}</p>
      </AlertDescription>
    </Alert>
  );
}

type ReadProblemProps = ReadProblemAlertProps & {
  onRetry: () => void;
  testId: string;
};

/**
 * Why a read of a Feature's page failed, with a way to ask again. A refusal of the session
 * (403) comes without the button: asking again gets the same answer.
 */
export function ReadProblem({
  error,
  onRetry,
  testId,
  titleKey,
}: ReadProblemProps) {
  return (
    <RetryableProblem
      alert={<ReadProblemAlert error={error} titleKey={titleKey} />}
      data-testid={testId}
      error={error}
      onRetry={onRetry}
      retryable={!isRefusedRead(error)}
    />
  );
}
