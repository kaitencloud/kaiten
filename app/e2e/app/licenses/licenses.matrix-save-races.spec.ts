import type { Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import { holdRequests, recordWrites } from '../_support/assertions/requests';
import { expectToast } from '../_support/assertions/toast';
import { LicenseMatrixDriver } from '../_support/drivers/license-matrix.driver';
import { LicensesListDriver } from '../_support/drivers/licenses-list.driver';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { createLicenseMatrixSaveModel } from './licenses.scenarios';

// Saving the licence matrix while the world moves: the person, who could
// change the buffer the save is writing from, and someone else, who saves a
// cell of the draft the save continues, or publishes that draft. Starter v1
// is published with Seats at 10, and its family has a draft, v2, Seats at 20.

const LICENSE_WRITES = /^\/api\/licenses(\/|$)/;
const GRANT_WRITES = /^\/api\/licenses\/[^/]+\/entitlements/;

type Write = { body: unknown; method: string; pathname: string };

const calls = (writes: Write[]) =>
  writes.map(({ method, pathname }) => `${method} ${pathname}`);

/** Someone else, in another tab, sets Seats on Starter v2. */
async function draftSeatsSavedElsewhere(page: Page, value: number) {
  await page.evaluate(
    (limit) =>
      fetch('/api/licenses/starter-v2/entitlements/seats', {
        body: JSON.stringify({
          limitCapExceededOveragePercent: 0,
          value: { type: 'number', value: limit },
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'PUT',
      }),
    value,
  );
}

/**
 * Someone else publishes Starter v2 right after the save has read it again,
 * as a draft, and before it writes: once the second read of the version has
 * answered, the first being the review's. Installed before the page loads,
 * as it wraps `fetch`.
 */
async function publishDraftAfterTheSaveReadsIt(page: Page) {
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    let reads = 0;
    window.fetch = async (input, init) => {
      const request = input instanceof Request ? input : undefined;
      const url = new URL(request?.url ?? String(input), location.href);
      const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
      const answer = await original(input, init);
      if (method === 'GET' && url.pathname === '/api/licenses/starter-v2') {
        reads += 1;
        if (reads === 2) {
          await original('/api/licenses/starter-v2/publish', {
            method: 'POST',
          });
        }
      }
      return answer;
    };
  });
}

test.describe('saving the licence matrix while things move', () => {
  test('holds the grid and the review still while a save runs', async ({
    page,
  }) => {
    const held = await holdRequests(page, { pathname: GRANT_WRITES });
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    const matrix = new LicenseMatrixDriver(page);

    // From the List view, so that Back would leave the matrix.
    await page.goto('/catalog/licenses');
    await new LicensesListDriver(page).openMatrix();
    await expect(matrix.columnHeads()).toHaveCount(2);
    await page.getByRole('button', { name: 'v2 draft →' }).click();
    await matrix.setLimit('Seats', 'Pro', '80');
    await matrix.openReview();
    await matrix.saveButton().click();
    await expect.poll(held.reached).toBe(1);

    // The review stays open, and nothing in it can be used. The button
    // pressed keeps the focus inside it, and the body can be scrolled.
    const review = matrix.review();
    const saving = review.getByRole('button', { name: 'Saving…' });
    await expect(saving).toBeDisabled();
    await expect(saving).toBeFocused();
    await expect(
      review.getByRole('group', { name: 'Review changes' }),
    ).toHaveAttribute('tabindex', '0');
    await expect(
      review.getByRole('button', { name: 'Keep editing' }),
    ).toBeDisabled();
    await expect(review.getByRole('button', { name: 'Close' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(review).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(review).toBeVisible();
    // Back to the List view would leave the matrix: held, and nothing asked.
    await page.evaluate(() => window.history.go(-2));
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(review).toBeVisible();

    // Under it, the grid edits nothing and publishes nothing.
    const grid = page.getByRole('table', {
      includeHidden: true,
      name: 'Licenses compared, entitlement by entitlement',
    });
    await expect(
      grid.getByRole('button', { includeHidden: true, name: '20' }),
    ).toHaveCount(0);
    await expect(
      grid.getByRole('button', { includeHidden: true, name: 'Publish' }),
    ).toBeDisabled();
    await expect(
      grid.getByRole('button', { includeHidden: true, name: 'New license' }),
    ).toBeDisabled();
    await expect(
      page
        .getByRole('region', { includeHidden: true, name: 'Unsaved changes' })
        .getByRole('button', { includeHidden: true, name: 'Discard' }),
    ).toBeDisabled();

    await held.release();
    await expectToast(page, 'Saved on 1 draft. Nothing was published.');
    await expect(review).toBeHidden();
    // Still on the matrix, which edits again.
    await expect(page).toHaveURL(/view=matrix/);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(matrix.changes()).toHaveCount(0);
    await expect(
      (await matrix.cell('Seats', 'Starter')).getByRole('button'),
    ).toBeEnabled();
  });

  test('reports a cell of the continued draft saved between the review and the click, and overwrites only once asked', async ({
    page,
  }) => {
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    const matrix = new LicenseMatrixDriver(page);
    const writes = recordWrites(page, LICENSE_WRITES);

    await matrix.goto(2);
    await matrix.setLimit('Seats', 'Starter', '15');
    await matrix.openReview();
    const starter = matrix.reviewed('Starter');
    await expect(starter.getByRole('listitem')).toHaveText(/from 20 to 15/);
    // Saved on the draft by someone else after the review read it.
    await draftSeatsSavedElsewhere(page, 18);
    writes.length = 0;

    await matrix.saveButton().click();

    const conflicts = matrix.review().getByRole('alert');
    await expect(conflicts).toContainText(
      'Seats in Starter v2: now 18, yours 15',
    );
    await expect(starter.getByRole('listitem')).toHaveText(/from 18 to 15/);
    await expect(matrix.saveButton()).toHaveText('Overwrite and save');
    expect(writes).toEqual([]);

    await matrix.saveButton().click();
    await expectToast(page, 'Saved on 1 draft. Nothing was published.');
    expect(calls(writes)).toEqual([
      'PUT /api/licenses/starter-v2/entitlements/seats',
    ]);
    expect(writes[0]?.body).toMatchObject({
      value: { type: 'number', value: 15 },
    });
  });

  test('reports a cell of the continued draft the review showed unchanged, saved before the click', async ({
    page,
  }) => {
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    const matrix = new LicenseMatrixDriver(page);
    const writes = recordWrites(page, LICENSE_WRITES);

    await matrix.goto(2);
    // v2 already holds 20: the review has nothing to write there.
    await matrix.setLimit('Seats', 'Starter', '20');
    await matrix.openReview();
    await expect(matrix.reviewed('Starter')).toContainText(
      'Nothing is left to write.',
    );
    await draftSeatsSavedElsewhere(page, 70);
    writes.length = 0;

    await matrix.saveButton().click();

    await expect(matrix.review().getByRole('alert')).toContainText(
      'Seats in Starter v2: now 70, yours 20',
    );
    await expect(matrix.saveButton()).toHaveText('Overwrite and save');
    expect(writes).toEqual([]);

    await matrix.saveButton().click();
    await expectToast(page, 'Saved on 1 draft. Nothing was published.');
    expect(calls(writes)).toEqual([
      'PUT /api/licenses/starter-v2/entitlements/seats',
    ]);
  });

  test('stops on a draft published between the review and the click, and shows the new draft the changes go to', async ({
    page,
  }) => {
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    const matrix = new LicenseMatrixDriver(page);
    const writes = recordWrites(page, LICENSE_WRITES);

    await matrix.goto(2);
    await matrix.setLimit('Seats', 'Starter', '15');
    await matrix.openReview();
    const starter = matrix.reviewed('Starter');
    await expect(starter).toContainText('v1, published → v2, draft');
    await page.evaluate(() =>
      fetch('/api/licenses/starter-v2/publish', { method: 'POST' }),
    );
    writes.length = 0;

    await matrix.saveButton().click();

    await expect(
      matrix.review().getByRole('alert').filter({
        hasText: 'Where some changes go has changed',
      }),
    ).toBeVisible();
    await expect(starter).toContainText('v1, published → v3, draft');
    expect(writes).toEqual([]);

    await matrix.saveButton().click();
    await expectToast(page, 'Saved on 1 draft. Nothing was published.');
    expect(calls(writes)).toEqual([
      'POST /api/licenses',
      'POST /api/licenses/starter-v3/entitlements',
    ]);
  });

  test('writes nothing on a draft published between the save’s read and its writes, says so, and saves to a new draft next', async ({
    page,
  }) => {
    await publishDraftAfterTheSaveReadsIt(page);
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    const matrix = new LicenseMatrixDriver(page);
    const writes = recordWrites(page, LICENSE_WRITES);

    await matrix.goto(2);
    await matrix.setLimit('Seats', 'Starter', '15');
    await matrix.openReview();
    await expect(matrix.reviewed('Starter')).toContainText(
      'v1, published → v2, draft',
    );
    await matrix.saveButton().click();

    await expectToast(
      page,
      'The save of Starter stopped: v2 was published meanwhile, so nothing was written on it; saving again puts these changes on a new draft.',
    );
    // Only the publication, by the other tab: no grant was sent.
    expect(calls(writes)).toEqual(['POST /api/licenses/starter-v2/publish']);
    await expect(matrix.changes()).toContainText('1 unsaved change');

    await matrix.openReview();
    await expect(matrix.reviewed('Starter')).toContainText(
      'v1, published → v3, draft',
    );
    await matrix.saveButton().click();
    await expectToast(page, 'Saved on 1 draft. Nothing was published.');
    expect(
      calls(writes).filter(
        (call) => call.includes('/starter-v2/') && !call.endsWith('/publish'),
      ),
    ).toEqual([]);
    // A new draft, from v1, with its grants.
    expect(calls(writes).slice(1)).toEqual([
      'POST /api/licenses',
      'POST /api/licenses/starter-v3/entitlements',
    ]);
    expect(writes[2]?.body).toMatchObject({
      entitlementSlug: 'seats',
      value: { type: 'number', value: 15 },
    });
  });

  test('starts another draft from the published version when asked, and leaves the family draft alone', async ({
    page,
  }) => {
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    const matrix = new LicenseMatrixDriver(page);
    const writes = recordWrites(page, LICENSE_WRITES);

    await matrix.goto(2);
    await matrix.setLimit('Seats', 'Starter', '15');
    await matrix.openReview();
    const starter = matrix.reviewed('Starter');
    await starter
      .getByRole('button', { name: 'Start another draft from v1' })
      .click();
    await expect(
      starter.getByRole('button', { name: 'Start another draft from v1' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(starter).toContainText('v1, published → v3, draft');
    // "Before" is what v1 holds now.
    await expect(starter.getByRole('listitem')).toHaveText(/from 10 to 15/);

    await matrix.saveButton().click();
    await expectToast(page, 'Saved on 1 draft. Nothing was published.');

    const created = writes.filter(
      (write) => write.pathname === '/api/licenses',
    );
    expect(created).toHaveLength(1);
    expect(created[0]?.body).toMatchObject({
      lifecycleState: 'DRAFT',
      name: 'Starter',
    });
    expect(
      writes.find(
        (write) =>
          write.pathname === '/api/licenses/starter-v3/entitlements' &&
          (write.body as { entitlementSlug: string }).entitlementSlug ===
            'seats',
      )?.body,
    ).toMatchObject({ value: { type: 'number', value: 15 } });
    expect(calls(writes).filter((call) => call.includes('starter-v2'))).toEqual(
      [],
    );
    await expect(page).toHaveURL(/versions=starter%3Astarter-v3/);
  });
});
