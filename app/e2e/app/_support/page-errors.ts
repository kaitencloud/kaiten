/**
 * The uncaught exceptions of the page that the suite lives with. An uncaught
 * exception, or a promise rejected with nobody to handle it, fails the test that
 * was running (`app-test.ts`), unless it matches an entry of this list.
 *
 * An entry is a defect of the console that is known and not fixed yet: its
 * `reason` says what it is, and the error stays visible here instead of in a red
 * suite. Add one only for an error of the console itself, never to hide the
 * error of a spec or of its mocks: those are fixed where they are.
 */
export type KnownPageError = {
  /** Matched against the message of the error. */
  pattern: RegExp;
  /** One line: what raises it, and why it is not fixed. */
  reason: string;
};

export const KNOWN_PAGE_ERRORS: readonly KnownPageError[] = [
  {
    pattern: /^Canceled$/,
    reason:
      'Monaco rejects a pending operation with "Canceled" when a CEL editor is disposed, as the rule dialog closes, and nothing handles it.',
  },
];

export function isKnownPageError(error: Error): boolean {
  return KNOWN_PAGE_ERRORS.some(({ pattern }) => pattern.test(error.message));
}

/** The errors of a page that the list does not account for. */
export function unexpectedPageErrors(errors: readonly Error[]): Error[] {
  return errors.filter((error) => !isKnownPageError(error));
}

/** What an assertion on the errors prints: each error with where it was thrown. */
export function describePageErrors(errors: readonly Error[]): string {
  if (errors.length === 0) return '';
  return [
    'The page raised an exception that nothing caught. Fix it, or, for a defect of the console that is known, list it in e2e/app/_support/page-errors.ts:',
    ...errors.map((error) => `  ${error.stack ?? error.message}`),
  ].join('\n');
}
