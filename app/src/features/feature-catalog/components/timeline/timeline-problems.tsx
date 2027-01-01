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

// Whether the session was refused, so that asking again gets the same answer.
const isRefusal = (error: unknown) =>
  isForbiddenError(error) || (isProblem(error) && error.status === 403);

/**
 * Why the history could not be read, in the API's words and under a title that speaks of the
 * timeline: the alert of the billing domain speaks of billing. It is the alert of the first
 * page (`TimelineProblem`) and of a next one (the `problem` of `LoadMoreFooter`).
 */
export function TimelineProblemAlert({ error }: { error: unknown }) {
  const { t } = useTranslation();
  const text = useProblemText(error);

  return (
    <Alert variant="destructive">
      <TriangleAlert />
      <AlertTitle>
        {t('Pages.Features.Detail.Timeline.Problem.title')}
      </AlertTitle>
      <AlertDescription>
        <p>{text}</p>
      </AlertDescription>
    </Alert>
  );
}

type TimelineProblemProps = {
  error: unknown;
  onRetry: () => void;
  testId: string;
};

/**
 * Why the first page of the history could not be read, with a way to ask again. A refusal of the
 * session (403) comes without the button: asking again gets the same answer.
 */
export function TimelineProblem({
  error,
  onRetry,
  testId,
}: TimelineProblemProps) {
  return (
    <RetryableProblem
      alert={<TimelineProblemAlert error={error} />}
      data-testid={testId}
      error={error}
      onRetry={onRetry}
      retryable={!isRefusal(error)}
    />
  );
}
