import { setTimeout as delay } from 'node:timers/promises';
import { test as base, expect } from '@playwright/test';
import {
  describeProblemCodeViolations,
  problemCodeViolation,
  type ProblemCodeViolation,
} from '@/e2e/msw/problem-code-check';
import { e2eNowInstant } from './clock';
import { startE2ECoverage, stopE2ECoverage } from './coverage';
import { describePageErrors, unexpectedPageErrors } from './page-errors';

export { expect };

// How long the end of a test waits for the body of a refusal that is still arriving.
const UNFINISHED_ANSWER_MS = 2_000;

export const test = base.extend({
  page: async ({ browserName, page }, use, testInfo) => {
    const collectCoverage = await startE2ECoverage(page, browserName);

    const unhandled: string[] = [];
    page.on('console', (message) => {
      if (message.text().startsWith('[MSW] Unhandled API request:'))
        unhandled.push(message.text());
    });
    // Every refusal the page receives must carry a problem code, and the status,
    // that the API answers (src/e2e/msw/problem-code-check.ts). The answers are read
    // as they arrive and judged once the test is over; one whose body is gone by then
    // (the page was closed), or never ends, is not judged.
    const answers: Promise<ProblemCodeViolation | undefined>[] = [];
    page.on('response', (response) => {
      if (response.status() < 400) return;
      answers.push(
        response.text().then(
          (body) =>
            problemCodeViolation({
              body,
              contentType: response.headers()['content-type'],
              method: response.request().method(),
              status: response.status(),
              url: response.url(),
            }),
          () => undefined,
        ),
      );
    });
    // An exception that nothing caught, or a promise that was rejected and nobody
    // handled, is a defect of the console even when the spec's own assertions hold:
    // the screen may still look right. The few the console is known to raise are
    // listed, with their reason, in ./page-errors.ts.
    const pageErrors: Error[] = [];
    page.on('pageerror', (error) => pageErrors.push(error));
    // A fixed time only: timers still run, so waits and debounces behave as on
    // the real clock. Set before the page loads, ahead of every page script.
    const now = e2eNowInstant();
    if (now) await page.clock.setFixedTime(now);
    // Starts strict MSW even when a spec installs no business model. The
    // default flags are already closed; a spec may install an explicit gate.
    await page.addInitScript(() => {
      const target = window as Window & { __KAITEN_E2E_MSW__?: unknown };
      target.__KAITEN_E2E_MSW__ ??= {};
    });
    let coverageError: unknown;

    try {
      await use(page);
    } finally {
      try {
        await stopE2ECoverage(page, testInfo, collectCoverage);
      } catch (error) {
        if (testInfo.status && testInfo.status !== testInfo.expectedStatus) {
          console.warn('Failed to stop E2E coverage after test failure', error);
        } else {
          coverageError = error;
        }
      }
    }

    if (coverageError) {
      throw coverageError;
    }
    expect(unhandled, 'Every API request must have a declared handler').toEqual(
      [],
    );
    // Without a limit, one body that never ends holds the test until its timeout.
    const giveUp = delay(UNFINISHED_ANSWER_MS, undefined, { ref: false });
    const violations = (
      await Promise.all(answers.map((answer) => Promise.race([answer, giveUp])))
    ).filter((violation) => violation !== undefined);
    expect(violations, describeProblemCodeViolations(violations)).toEqual([]);
    const uncaught = unexpectedPageErrors(pageErrors);
    expect(uncaught, describePageErrors(uncaught)).toEqual([]);
  },
});
export {
  expectAlertDialog,
  expectDialogClosed,
  expectEmptyState,
  expectErrorToast,
  expectPageHeading,
  expectToast,
  expectToastGone,
} from './assertions/toast';
export { type RecordedWrite, recordWrites } from './assertions/requests';
