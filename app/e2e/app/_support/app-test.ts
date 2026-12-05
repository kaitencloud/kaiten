import { test as base, expect } from '@playwright/test';
import {
  describeProblemCodeViolations,
  problemCodeViolation,
  type ProblemCodeViolation,
} from '@/e2e/msw/problem-code-check';
import { startE2ECoverage, stopE2ECoverage } from './coverage';

export { expect };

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
    // (the page was closed) is not judged.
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
    const violations = (await Promise.all(answers)).filter(
      (violation) => violation !== undefined,
    );
    expect(violations, describeProblemCodeViolations(violations)).toEqual([]);
  },
});
export {
  expectAlertDialog,
  expectDialogClosed,
  expectEmptyState,
  expectErrorToast,
  expectPageHeading,
  expectToast,
} from './assertions/toast';
export { type RecordedWrite, recordWrites } from './assertions/requests';
