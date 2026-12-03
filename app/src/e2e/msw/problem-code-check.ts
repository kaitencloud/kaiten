import {
  PROBLEM_CODE_EXCEPTIONS,
  PROBLEM_CODE_STATUSES,
} from '@/api-client/error-codes.gen';

/**
 * The check every mocked refusal goes through: the unit tests
 * (`src/__tests__/msw-setup.ts`), the application E2E suite
 * (`e2e/app/_support/app-test.ts`) and the Storybook tests (`.storybook/msw.ts`).
 *
 * A mocked answer with a status of 400 or more, whose JSON body (problem or
 * plain) has a string `code`, must carry a code the API answers, with the
 * status the API answers it with. The codes and statuses are the generated
 * `app/error-codes.json` (the Go API) and the two files kept by hand beside it,
 * `app/error-codes.saas-api.json` and `app/error-codes.exceptions.json`.
 *
 * Two things are deliberately not checked: `Retry-After` (tests use short
 * values on purpose) and `errors[].value`. An answer with no `code`, or that is
 * not JSON (a gateway's plain-text refusal), is not a problem answer and passes.
 */

/**
 * A code that starts with this prefix is how a test states that it uses a code
 * the API does not know on purpose, to see how the console treats one.
 */
export const TEST_CODE_PREFIX = 'Test.';

export type ProblemCodeViolation = {
  code: string;
  /** The statuses the API answers the code with, or `undefined` when it does not know it. */
  expected: readonly number[] | undefined;
  method: string;
  status: number;
  url: string;
};

export type MockedAnswer = {
  /** The body as text, read once the answer was sent. */
  body: string;
  contentType: string | null | undefined;
  method: string;
  status: number;
  url: string;
};

/** The first thing wrong with a mocked answer, or `undefined` when it is fine. */
export function problemCodeViolation(
  answer: MockedAnswer,
): ProblemCodeViolation | undefined {
  if (answer.status < 400) return undefined;
  if (!/json/i.test(answer.contentType ?? '')) return undefined;

  const code = codeOf(answer.body);
  if (code === undefined || code.startsWith(TEST_CODE_PREFIX)) return undefined;

  const exception = PROBLEM_CODE_EXCEPTIONS.get(code);
  if (
    exception &&
    (exception.status === undefined || exception.status === answer.status)
  ) {
    return undefined;
  }

  const expected =
    PROBLEM_CODE_STATUSES.get(code) ??
    (exception?.status === undefined ? undefined : [exception.status]);
  if (expected?.includes(answer.status)) return undefined;

  return {
    code,
    expected,
    method: answer.method,
    status: answer.status,
    url: answer.url,
  };
}

function codeOf(body: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== 'object' || parsed === null) return undefined;
    const { code } = parsed as { code?: unknown };
    return typeof code === 'string' ? code : undefined;
  } catch {
    return undefined;
  }
}

/** The message of a failed test: what was answered, what the API answers, where to look. */
export function describeProblemCodeViolations(
  violations: readonly ProblemCodeViolation[],
): string {
  const lines = violations.map(
    ({ code, expected, method, status, url }) =>
      `  ${method} ${url} answered ${status} ${code}: ` +
      (expected
        ? `the API answers ${expected.join(' or ')}`
        : 'the code is unknown to the API'),
  );
  return [
    'A mocked refusal disagrees with the problem codes of the API:',
    ...lines,
    'Answer with a code and a status the API answers: app/error-codes.json lists the Go API,',
    'app/error-codes.saas-api.json the saas-api service. A code the console makes up, or an answer',
    'that comes from neither, goes in app/error-codes.exceptions.json with its reason. A test that',
    `uses a code the API does not know on purpose names it ${TEST_CODE_PREFIX}Something.`,
  ].join('\n');
}

/**
 * Collects the violations of the answers a Mock Service Worker network sends
 * (`response:mocked` of `msw/node`, and of `defineNetwork`), then hands them
 * over once the answers were read.
 */
export function createProblemCodeRecorder() {
  const pending: Promise<void>[] = [];
  const violations: ProblemCodeViolation[] = [];

  return {
    /** Records an answer. The response is cloned: the page still reads it. */
    record(request: Request, response: Response) {
      if (response.status < 400) return;
      const answer = response.clone();
      pending.push(
        answer.text().then(
          (body) => {
            const violation = problemCodeViolation({
              body,
              contentType: answer.headers.get('content-type'),
              method: request.method,
              status: answer.status,
              url: request.url,
            });
            if (violation) violations.push(violation);
          },
          () => undefined,
        ),
      );
    },
    /** The violations of everything recorded since the last call; empties the recorder. */
    async take(): Promise<ProblemCodeViolation[]> {
      await Promise.all(pending.splice(0));
      return violations.splice(0);
    },
  };
}
