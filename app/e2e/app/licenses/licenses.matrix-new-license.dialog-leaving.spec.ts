import type { Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
} from '../_support/assertions/history';
import { expectToast } from '../_support/assertions/toast';
import { LicenseMatrixDriver } from '../_support/drivers/license-matrix.driver';
import { LicensesListDriver } from '../_support/drivers/licenses-list.driver';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { createLicenseMatrixSaveModel } from './licenses.scenarios';

// How a person leaves the dialog a new licence is added in from the matrix. The dialog is the
// `newLicense` search parameter of the Matrix view, and is left by going back to where it was
// opened from, so that the back button never opens it again, empty. A creation goes back too
// when the matrix beneath already shows every family; when the link lists the families shown,
// the matrix that lists the new one takes the place of the dialog's entry. A dialog opened by its
// address alone has nothing below it: it takes the place of its own entry with the matrix.

const LIST = '/catalog/licenses';
const MATRIX = `${LIST}?view=matrix`;

type Way = 'Cancel' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Escape'];

test.beforeEach(async ({ page }) => {
  await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
});

/** The matrix, reached by the switch of the views from the list: the list is below it. */
async function arriveOnTheMatrix(page: Page, matrix: LicenseMatrixDriver) {
  await arriveFromAnotherPage(page, LIST, async () => {
    await new LicensesListDriver(page).expectLoaded();
    await new LicensesListDriver(page).openMatrix();
    await expect(matrix.columnHeads()).toHaveCount(2);
  });
}

async function openTheDialog(page: Page, matrix: LicenseMatrixDriver) {
  await matrix.matrix().getByRole('button', { name: 'New license' }).click();
  await expect(matrix.newLicenseDialog()).toBeVisible();
  await expect(page).toHaveURL(`${MATRIX}&newLicense=true`);
}

/** Closes the open dialog, by its Cancel button or the Escape key, and waits for it to be gone. */
async function close(page: Page, matrix: LicenseMatrixDriver, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else {
    await matrix
      .newLicenseDialog()
      .getByRole('button', { name: 'Cancel' })
      .click();
  }
  await expect(matrix.newLicenseDialog()).toHaveCount(0);
}

test.describe('the dialog of a new licence, opened from the matrix', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the matrix, and the back button leaves the matrix for the list`, async ({
      page,
    }) => {
      const matrix = new LicenseMatrixDriver(page);
      await arriveOnTheMatrix(page, matrix);
      await openTheDialog(page, matrix);

      await close(page, matrix, way);

      await expect(page).toHaveURL(MATRIX);
      await expect(matrix.columnHeads()).toHaveCount(2);
      await expectBackLeavesFor(page, LIST);
      await new LicensesListDriver(page).expectLoaded();
    });
  }

  test('is left by a creation for the matrix showing the new licence, and the back button leaves it for the list', async ({
    page,
  }) => {
    const matrix = new LicenseMatrixDriver(page);
    await arriveOnTheMatrix(page, matrix);

    await matrix.fillNewLicense('Team', 'No entitlement');

    await expectToast(page, 'Team was created as a draft.');
    await expect(matrix.newLicenseDialog()).toHaveCount(0);
    await expect(page).toHaveURL(MATRIX);

    await expect(matrix.columnHead('Team')).toBeVisible();
    await expectBackLeavesFor(page, LIST);
    await new LicensesListDriver(page).expectLoaded();
  });

  test('is left by a creation for the matrix whose link lists the new licence, and the back button leaves it for the list before it', async ({
    page,
  }) => {
    const matrix = new LicenseMatrixDriver(page);
    const shown = () =>
      new URL(page.url()).searchParams.get('families')?.split(',') ?? [];
    await arriveOnTheMatrix(page, matrix);
    // Legacy shown as well: the link now lists the licences it shows.
    await page.getByRole('button', { name: '2 licenses' }).click();
    await page.getByRole('menuitemcheckbox', { name: /Legacy/ }).click();
    await page.keyboard.press('Escape');
    await expect.poll(shown).toHaveLength(3);
    const listed = page.url();

    await matrix.fillNewLicense('Team', 'No entitlement');

    await expectToast(page, 'Team was created as a draft.');
    await expect(matrix.newLicenseDialog()).toHaveCount(0);
    await expect.poll(shown).toHaveLength(4);
    await expect(matrix.columnHead('Team')).toBeVisible();
    await expectBackLeavesFor(page, listed);
    await expect(matrix.columnHeads()).toHaveCount(3);
  });
});

test.describe('the dialog of a new licence, opened by its address', () => {
  test('is left with Cancel for the matrix, which is then the only entry of the console', async ({
    page,
  }) => {
    const matrix = new LicenseMatrixDriver(page);
    await page.goto(`${MATRIX}&newLicense=true`);
    await expect(matrix.newLicenseDialog()).toBeVisible();

    await close(page, matrix, 'Cancel');

    await expect(page).toHaveURL(MATRIX);
    await expect(matrix.columnHeads()).toHaveCount(2);
    await expectOnlyEntry(page);
  });

  test('is left by a creation for the matrix showing the new licence, which is then the only entry of the console', async ({
    page,
  }) => {
    const matrix = new LicenseMatrixDriver(page);
    await page.goto(`${MATRIX}&newLicense=true`);
    await expect(matrix.newLicenseDialog()).toBeVisible();
    const dialog = matrix.newLicenseDialog();
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Team');
    await dialog.getByRole('button', { name: 'Create the draft' }).click();

    await expectToast(page, 'Team was created as a draft.');
    await expect(page).toHaveURL(MATRIX);
    await expect(matrix.columnHead('Team')).toBeVisible();
    await expectOnlyEntry(page);
  });
});
