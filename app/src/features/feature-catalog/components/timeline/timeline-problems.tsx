import { ReadProblem, ReadProblemAlert } from '@/domains/feature-catalog';

const TITLE_KEY = 'Pages.Features.Detail.Timeline.Problem.title';

/**
 * Why the history could not be read, in the API's words and under a title that speaks of the
 * timeline: the alert of the billing domain speaks of billing. It is the alert of the first
 * page (`TimelineProblem`) and of a next one (the `problem` of `LoadMoreFooter`).
 */
export function TimelineProblemAlert({ error }: { error: unknown }) {
  return <ReadProblemAlert error={error} titleKey={TITLE_KEY} />;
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
    <ReadProblem
      error={error}
      onRetry={onRetry}
      testId={testId}
      titleKey={TITLE_KEY}
    />
  );
}
