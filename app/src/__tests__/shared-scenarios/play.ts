import {
  compareAnswer,
  parseDocument,
  saveVariables,
  type Answer,
} from '../../../e2e/app/_support/shared-scenarios/answer';
import {
  fill,
  type Variables,
} from '../../../e2e/app/_support/shared-scenarios/compare';
import type {
  Expect,
  Step,
} from '../../../e2e/app/_support/shared-scenarios/format';

// Plays the steps of one scenario against the mock, as the console calls it:
// with fetch, through Mock Service Worker. The comparison is the Go test's, in
// e2e/app/_support/shared-scenarios.

const API = 'http://api.test/api';

/**
 * Plays one step and returns what is wrong with the answer. `advance` moves
 * the mock's clock by a number of seconds. A deviation replaces the expectation
 * and must still be needed: when the mock answers as the API does, it is not.
 */
export async function playStep(
  step: Step,
  vars: Variables,
  clock: { advance: (seconds: number) => void; now: () => Date },
): Promise<string[]> {
  const { now } = clock;
  if (step.wait) clock.advance(step.wait);
  const [method, template] = step.call.split(' ');
  const path = fill(template, vars, now);
  const body = step.body == null ? undefined : fill(step.body, vars, now);
  const response = await fetch(`${API}${path}`, {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
    method,
  });
  const text = await response.text();
  const answer: Answer = {
    document: parseDocument(text),
    header: (name) => response.headers.get(name),
    status: response.status,
    text,
  };
  const label = `${method} ${path}`;
  const against = (want: Expect) =>
    compareAnswer(label, want, answer, vars, now);

  const deviation = step.deviations?.[0];
  // When the mock answers as the API does, the deviation is useless whatever
  // else it says, and that is the one thing to tell.
  const diffs =
    deviation && against(step.expect).length === 0
      ? [
          `${label}: the mock now answers as the API does: delete the deviation (${deviation.reason})`,
        ]
      : against(deviation ? deviation.expect : step.expect);
  diffs.push(...saveVariables(label, step.save, answer, vars));
  return diffs;
}
