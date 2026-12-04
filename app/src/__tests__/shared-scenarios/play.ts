import { dig, fill, subsetDiff, type Variables } from './compare';
import type { Expect, Step } from './format';

// Plays the steps of one scenario against the mock, as the console calls it:
// with fetch, through Mock Service Worker. The comparison is the Go test's.

const API = 'http://api.test/api';

/** How the answer differs from what `want` says; empty when it is as said. */
function compare(
  label: string,
  want: Expect,
  response: Response,
  document: unknown,
  text: string,
  vars: Variables,
  now: () => Date,
): string[] {
  if (response.status !== want.status) {
    return [
      `${label} answered ${response.status}, expected ${want.status}: ${text.slice(0, 400)}`,
    ];
  }
  const diffs: string[] = [];
  if (want.code) {
    const [, got] = dig(document, 'code');
    if (got !== want.code) {
      diffs.push(`${label}: code is ${String(got)}, expected ${want.code}`);
    }
  }
  for (const [i, wanted] of (want.errors ?? []).entries()) {
    const expected = fill(wanted, vars, now);
    const [found, got] = dig(document, `errors.${i}`);
    const diff = found
      ? subsetDiff(expected, got, `errors[${i}]`)
      : `errors[${i}] is missing, expected ${JSON.stringify(expected)}`;
    if (diff) diffs.push(`${label}: ${diff}`);
  }
  for (const [path, wanted] of Object.entries(want.body ?? {})) {
    const expected = fill(wanted, vars, now);
    const [found, got] = dig(document, path);
    const diff = found
      ? subsetDiff(expected, got, `body.${path}`)
      : `body.${path} is missing, expected ${JSON.stringify(expected)}`;
    if (diff) diffs.push(`${label}: ${diff}`);
  }
  for (const [name, value] of Object.entries(want.headers ?? {})) {
    // As the Go side reads it: an absent header is an empty one.
    const got = response.headers.get(name) ?? '';
    if (got !== value) {
      diffs.push(
        `${label}: header ${name} is ${JSON.stringify(got)}, expected ${JSON.stringify(value)}`,
      );
    }
  }
  return diffs;
}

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
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    document = undefined;
  }
  const label = `${method} ${path}`;
  const against = (want: Expect) =>
    compare(label, want, response, document, text, vars, now);

  const deviation = step.deviations?.[0];
  // When the mock answers as the API does, the deviation is useless whatever
  // else it says, and that is the one thing to tell.
  const diffs =
    deviation && against(step.expect).length === 0
      ? [
          `${label}: the mock now answers as the API does: delete the deviation (${deviation.reason})`,
        ]
      : against(deviation ? deviation.expect : step.expect);
  for (const [name, path] of Object.entries(step.save ?? {})) {
    const [found, value] = dig(document, path);
    if (!found) {
      diffs.push(
        `${label}: cannot save ${name}, nothing at "${path}" in ${text.slice(0, 400)}`,
      );
    } else {
      vars[name] = typeof value === 'string' ? value : JSON.stringify(value);
    }
  }
  return diffs;
}
