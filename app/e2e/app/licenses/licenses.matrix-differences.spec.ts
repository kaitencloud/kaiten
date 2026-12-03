import { readFile } from 'node:fs/promises';
import { expect, test } from '../_support/app-test';
import { expectToast } from '../_support/assertions/toast';
import { LicenseMatrixDriver } from '../_support/drivers/license-matrix.driver';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { createLicenseMatrixSaveModel } from './licenses.scenarios';

// What the matrix's cells show now, the unsaved edits on top of what is saved:
// "differences only" compares that, and keeps a row while it is being edited;
// a combined entitlement shows the total its sources make, and follows the
// unsaved edits of its sources with a mark of its own, without being an edit
// itself. The CSV writes
// the saved values, and says so while edits are pending.

test.describe('what the licence matrix shows now', () => {
  let matrix: LicenseMatrixDriver;

  test.beforeEach(async ({ page }) => {
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    matrix = new LicenseMatrixDriver(page);
    await matrix.goto(2);
  });

  const row = (name: string) =>
    matrix.matrix().getByRole('rowheader', { name });

  test('compares the unsaved edits, keeps a row being edited, and lets it go once saved', async ({
    page,
  }) => {
    // Pro v1 beside the Starter v2 draft: both include SSO, so it goes.
    await page.getByRole('button', { name: 'v2 draft →' }).click();
    await page.getByRole('switch', { name: 'Differences only' }).click();
    await expect(page).toHaveURL(/diff=true/);
    await expect(row('SSO')).toHaveCount(0);
    await expect(row('Seats')).toBeVisible();
    await expect(row('Capacity')).toBeVisible();
    await expect(page.getByText(/^3 entitlements · /)).toBeVisible();

    // Pro's Seats set to Starter's 20: the cells now read the same, and the
    // row stays while its edit is not saved. Capacity, which Seats makes,
    // reads 30 units on both, and goes.
    await matrix.setLimit('Seats', 'Pro', '20');
    await expect(await matrix.cell('Seats', 'Pro')).toHaveAccessibleName(
      /^20, changed from 50, soft limit \+20%/,
    );
    await expect(row('Seats')).toBeVisible();
    await expect(row('Capacity')).toHaveCount(0);
    // The toolbar counts the rows shown: Seats and Branding.
    await expect(page.getByText(/^2 entitlements · /)).toBeVisible();

    await matrix.openReview();
    await matrix.saveButton().click();
    await expectToast(page, 'Saved on 1 draft. Nothing was published.');

    // Saved, the buffer is empty: Pro's new draft reads 20 as Starter does,
    // and the row leaves.
    await expect(page).toHaveURL(/versions=pro%3Apro-v2/);
    await expect(matrix.changes()).toHaveCount(0);
    await expect(row('Seats')).toHaveCount(0);
    await expect(row('Branding')).toBeVisible();
  });

  test('exports the saved values while edits are pending, and says so', async ({
    page,
  }, testInfo) => {
    const exportButton = page.getByRole('button', { name: 'Export CSV' });
    const note = page.getByText('Exports the saved values only');
    await page.getByRole('switch', { name: 'Differences only' }).click();
    await expect(note).toHaveCount(0);

    // Pro's Seats set to Starter's 10: the grid keeps Seats for its edit, and
    // Capacity, now 15 units on both, leaves the screen.
    await matrix.setLimit('Seats', 'Pro', '10');
    await expect(row('Capacity')).toHaveCount(0);
    await expect(note).toBeVisible();
    await expect(exportButton).toHaveAccessibleDescription(
      'Exports the saved values only',
    );

    const download = page.waitForEvent('download');
    await exportButton.click();
    const filePath = testInfo.outputPath('matrix.csv');
    await (await download).saveAs(filePath);
    const lines = (await readFile(filePath, 'utf8')).split(/\r?\n/);
    // As saved, Seats and Capacity differ: both are written, with Pro's saved
    // values, not the edit the grid shows.
    const line = (slug: string) =>
      lines.find((item) => item.includes(`,${slug},`));
    expect(line('seats')).toContain('"50, soft limit +20%"');
    expect(line('capacity')).toContain('75 units');

    // Discarded, nothing is pending: the line goes.
    await matrix.changes().getByRole('button', { name: 'Discard' }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Discard' })
      .click();
    await expect(note).toHaveCount(0);
  });

  test('shows a combined entitlement’s total, and follows an unsaved edit of its sources', async () => {
    const capacity = () => matrix.cell('Capacity', 'Starter');
    await expect(await capacity()).toHaveAccessibleName(
      '15 units, computed from its sources: 1.5 × Seats (10)',
    );

    // Seats edited on Starter: the total moves with it, and says so, with its
    // saved total, in its name and its tooltip. It is no change of its own: a
    // lighter mark than an edited cell's, and not counted.
    await matrix.setLimit('Seats', 'Starter', '7');
    const follows =
      '10.5 units, computed from its sources: 1.5 × Seats (7) Reads unsaved changes of its sources; saved: 15 units.';
    await expect(await capacity()).toHaveAccessibleName(follows);
    await expect((await capacity()).locator('[title]')).toHaveAttribute(
      'title',
      follows,
    );
    await expect(
      (await capacity()).locator('[data-slot="follows-unsaved-mark"]'),
    ).toHaveCount(1);
    await expect(
      (await capacity()).locator('[data-slot="unsaved-mark"]'),
    ).toHaveCount(0);
    await expect(matrix.changes()).toContainText('1 unsaved change');
    // Pro's own total does not move, and is unmarked.
    await expect(await matrix.cell('Capacity', 'Pro')).toHaveAccessibleName(
      '75 units, computed from its sources: 1.5 × Seats (50)',
    );
    await expect(
      (await matrix.cell('Capacity', 'Pro')).locator(
        '[data-slot="follows-unsaved-mark"]',
      ),
    ).toHaveCount(0);

    // Seats not included: Starter grants none of the sources.
    await (await matrix.cell('Seats', 'Starter')).getByRole('button').click();
    const editor = matrix.editor('Seats');
    await editor.getByRole('button', { name: 'Not included' }).click();
    await editor.getByRole('button', { name: 'Apply' }).click();
    await expect(await capacity()).toHaveAccessibleName(
      'Not included: this version grants none of its sources Reads unsaved changes of its sources; saved: 15 units.',
    );

    // The review lists Seats alone: the total is never written.
    await matrix.openReview();
    await expect(matrix.reviewed('Starter').getByRole('listitem')).toHaveText([
      /Seats/,
    ]);
  });
});
