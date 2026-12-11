import type { Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import { LicensesListDriver } from '../_support/drivers/licenses-list.driver';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { createLicenseMatrixModel } from './licenses.scenarios';

// The Matrix view of the Licenses page: every licence side by side, entitlement
// by entitlement. What it shows is in the URL. Editing it is
// licenses.matrix-edit.spec.ts.

const matrix = (page: Page) =>
  page.getByRole('table', {
    name: 'Licenses compared, entitlement by entitlement',
  });

const columnHeads = (page: Page) =>
  matrix(page)
    .getByRole('columnheader')
    .filter({ hasNot: page.getByText('Entitlement', { exact: true }) });

/** The cell of an entitlement's row under a licence, as a screen reader names it. */
async function cell(page: Page, entitlement: string, license: string) {
  // The heads are read once drawn: after a navigation they may not be yet.
  await expect(
    columnHeads(page).filter({ hasText: license }).first(),
  ).toBeVisible();
  const heads = await columnHeads(page).allInnerTexts();
  const index = heads.findIndex((head) => head.startsWith(license));
  expect(index, `no column ${license}`).toBeGreaterThanOrEqual(0);

  return matrix(page)
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: entitlement }) })
    .first()
    .getByRole('cell')
    .nth(index);
}

test.describe('the licence matrix', () => {
  test.beforeEach(async ({ page }) => {
    await installLicenseAppMocks(page, createLicenseMatrixModel());
  });

  test('is chosen with the view switch, which stays on the same line of the toolbar and keeps the focus, in place of tabs', async ({
    page,
  }) => {
    await page.goto('/catalog/licenses');
    const licenses = new LicensesListDriver(page);
    await licenses.expectLoaded();

    // Views of the same licences, not sections: no tabs, and a switch with the list pressed.
    await expect(page.getByRole('tab')).toHaveCount(0);
    await expect(licenses.viewButton('list')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(licenses.viewButton('matrix')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    // In the list, left of the button that creates a licence.
    const inList = await licenses.viewSwitch().boundingBox();
    const create = await page
      .getByRole('link', { name: 'New License' })
      .boundingBox();
    expect(inList && create && inList.x + inList.width <= create.x).toBe(true);

    await licenses.openMatrix();

    await expect(page).toHaveURL(/\/catalog\/licenses\?view=matrix$/);
    await expect(columnHeads(page)).toHaveCount(2);
    await expect(licenses.viewButton('matrix')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(licenses.viewButton('matrix')).toBeFocused();
    // On the line of the toolbar it was on, left of the export.
    const inMatrix = await licenses.viewSwitch().boundingBox();
    const exportButton = await page
      .getByRole('button', { name: 'Export' })
      .boundingBox();
    expect(
      inMatrix && exportButton && inMatrix.x + inMatrix.width <= exportButton.x,
    ).toBe(true);
    expect(Math.abs((inMatrix?.y ?? 0) - (inList?.y ?? 99))).toBeLessThan(2);

    await licenses.openList();

    await expect(page).toHaveURL(/\/catalog\/licenses$/);
    await expect(licenses.viewButton('list')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(licenses.viewButton('list')).toBeFocused();
  });

  test('compares the licences on what each grants, and keeps the comparison in the link', async ({
    page,
  }) => {
    await page.goto('/catalog/licenses');
    await new LicensesListDriver(page).openMatrix();
    await expect(page).toHaveURL(/view=matrix/);

    // The families that are not wholly archived, each in the version it serves.
    await expect(columnHeads(page)).toHaveCount(2);
    await expect(columnHeads(page).nth(0)).toContainText('Pro');
    await expect(columnHeads(page).nth(1)).toContainText('Starter');

    await expect(await cell(page, 'Seats', 'Starter')).toHaveAccessibleName(
      '10',
    );
    await expect(await cell(page, 'Seats', 'Pro')).toHaveAccessibleName(
      '50, soft limit +20%',
    );
    // A BOOLEAN cell holds its one-click toggle, whose name is its value,
    // and the button of its note.
    await expect(
      (await cell(page, 'SSO', 'Starter')).getByRole('button').first(),
    ).toHaveAccessibleName('Not included');
    await expect(
      (await cell(page, 'SSO', 'Pro')).getByRole('button').first(),
    ).toHaveAccessibleName('Included');
    // No version grants a combined entitlement: it is the total its sources
    // make, a soft limit counting its threshold (1.5 × 50).
    await expect(await cell(page, 'Capacity', 'Pro')).toHaveAccessibleName(
      '75 units, computed from its sources: 1.5 × Seats (50)',
    );
    await expect(await cell(page, 'Capacity', 'Starter')).toHaveAccessibleName(
      '15 units, computed from its sources: 1.5 × Seats (10)',
    );

    // Only what differs: no version grants Exports, so its row goes.
    await page.getByRole('switch').click();
    await expect(page).toHaveURL(/diff=true/);
    await expect(page.getByRole('rowheader', { name: 'Exports' })).toHaveCount(
      0,
    );
    await expect(page.getByRole('rowheader', { name: 'Seats' })).toBeVisible();
    // Their totals differ: the combined row stays.
    await expect(
      page.getByRole('rowheader', { name: /Capacity/ }),
    ).toBeVisible();

    // Starter has a draft: one click shows it, and what it grants.
    await page.getByRole('button', { name: 'v2 draft →' }).click();
    await expect(page).toHaveURL(/versions=starter%3Astarter-v2/);
    await expect(await cell(page, 'Seats', 'Starter')).toHaveAccessibleName(
      '20',
    );
    // The draft includes SSO, as Pro does: the row no longer differs, and goes.
    await expect(page.getByRole('rowheader', { name: 'SSO' })).toHaveCount(0);

    // A reload opens the same comparison.
    await page.reload();
    await expect(await cell(page, 'Seats', 'Starter')).toHaveAccessibleName(
      '20',
    );
    await expect(page.getByRole('rowheader', { name: 'Exports' })).toHaveCount(
      0,
    );
  });

  test('shows an archived licence on request, and every version of a family side by side', async ({
    page,
  }) => {
    await page.goto('/catalog/licenses?view=matrix');

    await page.getByRole('button', { name: '2 licenses' }).click();
    await page.getByRole('menuitemcheckbox', { name: /Legacy/ }).click();
    await page.keyboard.press('Escape');
    await expect(columnHeads(page)).toHaveCount(3);
    await expect(await cell(page, 'Seats', 'Legacy')).toHaveAccessibleName('3');

    await page
      .getByRole('button', { name: 'Show every version of Starter' })
      .click();
    await expect(page).toHaveURL(/all=starter/);
    await expect(columnHeads(page)).toHaveCount(4);

    await page
      .getByRole('searchbox', { name: 'Search an entitlement' })
      .fill('sso');
    await expect(page.getByRole('rowheader', { name: 'Seats' })).toHaveCount(0);
    await expect(page.getByRole('rowheader', { name: 'SSO' })).toBeVisible();

    // The back button leaves the search, and the field says so.
    await page.goBack();
    await expect(
      page.getByRole('searchbox', { name: 'Search an entitlement' }),
    ).toHaveValue('');
    await expect(page.getByRole('rowheader', { name: 'Seats' })).toBeVisible();
  });
});
