import type { Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import { recordWrites } from '../_support/assertions/requests';
import { LicenseMatrixDriver } from '../_support/drivers/license-matrix.driver';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { createLicenseMatrixSaveModel } from './licenses.scenarios';

// The two refusals of a mark that a save of the matrix can meet: someone
// else moves the draft between the save's checks and its write of the notes.
// Published, the draft takes no mark (422 ToDecideOnDraftOnly); granted the
// cell, it is decided (409 EntitlementGranted). The save stops, says why in
// the person's words, and keeps the mark in the buffer. Starter v2 is a draft
// that does not grant Exports.

const LICENSE_WRITES = /^\/api\/licenses(\/|$)/;
const NOTES_WRITE = '/api/licenses/starter-v2/entitlement-notes';

/**
 * Right before the save's write of Starter v2's notes leaves, someone else
 * sends `action` (a path and a body). Installed before the page loads, as it
 * wraps `fetch`.
 */
async function beforeTheNotesWrite(
  page: Page,
  action: { body?: unknown; path: string },
) {
  await page.addInitScript(
    ({ body, notes, path }) => {
      const original = window.fetch.bind(window);
      let done = false;
      window.fetch = async (input, init) => {
        const request = input instanceof Request ? input : undefined;
        const url = new URL(request?.url ?? String(input), location.href);
        const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
        if (!done && method === 'PUT' && url.pathname === notes) {
          done = true;
          await original(path, {
            body: body === undefined ? undefined : JSON.stringify(body),
            headers: { 'Content-Type': 'application/json' },
            method: 'POST',
          });
        }
        return original(input, init);
      };
    },
    { body: action.body, notes: NOTES_WRITE, path: action.path },
  );
}

async function markExportsAndSave(page: Page) {
  const matrix = new LicenseMatrixDriver(page);
  await matrix.goto(2);
  await page.getByRole('button', { name: 'v2 draft →' }).click();
  await matrix.writeNote('Exports', 'Starter', 'Decide with sales', true);
  await matrix.openReview();
  await matrix.saveButton().click();
  return matrix;
}

test.describe('a mark the API refuses in the middle of a matrix save', () => {
  test.beforeEach(async ({ page }) => {
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
  });

  test('says only a draft has cells to decide when the draft was published meanwhile, and keeps the mark', async ({
    page,
  }) => {
    await beforeTheNotesWrite(page, {
      path: '/api/licenses/starter-v2/publish',
    });
    const writes = recordWrites(page, LICENSE_WRITES);
    const matrix = await markExportsAndSave(page);

    await expect(
      page.getByText(
        /Only a draft has cells to decide\. The note can still be saved without the mark\./,
      ),
    ).toBeVisible();
    expect(
      writes
        .filter(({ pathname }) => pathname === NOTES_WRITE)
        .map(({ method }) => method),
    ).toEqual(['PUT']);
    // Nothing was written: the mark waits in the buffer.
    await expect(matrix.changes()).toBeVisible();
  });

  test('names the cell when someone granted it meanwhile, and keeps the mark', async ({
    page,
  }) => {
    await beforeTheNotesWrite(page, {
      body: {
        entitlementSlug: 'exports',
        limitCapExceededOveragePercent: 0,
        value: { type: 'number', value: 5 },
      },
      path: '/api/licenses/starter-v2/entitlements',
    });
    const matrix = await markExportsAndSave(page);

    await expect(
      page.getByText(
        /This version grants Exports: a granted cell is decided, and cannot be marked to decide\./,
      ),
    ).toBeVisible();
    await expect(matrix.changes()).toBeVisible();
  });
});
