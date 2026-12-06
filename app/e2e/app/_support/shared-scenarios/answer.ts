import { dig, fill, subsetDiff, type Variables } from './compare';
import type { Expect, Step } from './format';

// How the answer to a step is read, whoever played it: the console's unit suite
// against the mock (fetch) and the authenticated stack against the real API
// (Playwright's request). Each wraps what it received in an `Answer`; the
// comparison and the saving of variables are the Go test's, written once here.

/** What a player received for a step, whatever carried it. */
export type Answer = {
  /** The body decoded as JSON; `undefined` when it is not. */
  document: unknown;
  /** A header by name, `null` when the answer has none. */
  header: (name: string) => string | null;
  status: number;
  /** The body as received, quoted in a message. */
  text: string;
};

/** Decodes a body as the Go test does: a body that is not JSON has no document. */
export function parseDocument(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** How the answer differs from what `want` says; empty when it is as said. */
export function compareAnswer(
  label: string,
  want: Expect,
  answer: Answer,
  vars: Variables,
  now: () => Date,
): string[] {
  if (answer.status !== want.status) {
    return [
      `${label} answered ${answer.status}, expected ${want.status}: ${answer.text.slice(0, 400)}`,
    ];
  }
  const { document } = answer;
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
    const got = answer.header(name) ?? '';
    if (got !== value) {
      diffs.push(
        `${label}: header ${name} is ${JSON.stringify(got)}, expected ${JSON.stringify(value)}`,
      );
    }
  }
  return diffs;
}

/**
 * Takes the variables a step saves from its answer, whether it matched or not,
 * into `vars`, and returns what could not be saved.
 */
export function saveVariables(
  label: string,
  save: Step['save'],
  answer: Answer,
  vars: Variables,
): string[] {
  const diffs: string[] = [];
  for (const [name, path] of Object.entries(save ?? {})) {
    const [found, value] = dig(answer.document, path);
    if (!found) {
      diffs.push(
        `${label}: cannot save ${name}, nothing at "${path}" in ${answer.text.slice(0, 400)}`,
      );
    } else {
      vars[name] = typeof value === 'string' ? value : JSON.stringify(value);
    }
  }
  return diffs;
}
