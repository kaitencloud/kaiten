import type { Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import { LicensesListDriver } from '../_support/drivers/licenses-list.driver';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import { createLicenseMatrixEditModel } from './licenses.scenarios';

// Editing the licence matrix: a cell opens the editor of its type, and what is
// changed waits, marked, in the page until it is saved or discarded. An edit
// in a published column is meant for a new draft of its family: the matrix
// never writes on a published version. Nothing here is sent.

const NEW_DRAFT = 'not saved: goes to a new draft of this license';

const matrix = (page: Page) =>
  page.getByRole('table', {
    name: 'Licenses compared, entitlement by entitlement',
  });

const columnHeads = (page: Page) =>
  matrix(page)
    .getByRole('columnheader')
    .filter({ hasNot: page.getByText('Entitlement', { exact: true }) });

/** The cell of an entitlement's row under a licence. */
async function cell(page: Page, entitlement: string, license: string) {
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

const changes = (page: Page) =>
  page.getByRole('region', { name: 'Unsaved changes' });

const discardDialog = (page: Page) => page.getByRole('alertdialog');

async function openMatrix(page: Page) {
  await page.goto('/catalog/licenses?view=matrix');
  await expect(columnHeads(page)).toHaveCount(2);
}

/** Opens the editor of a cell and returns it. */
async function openEditor(page: Page, entitlement: string, license: string) {
  await (await cell(page, entitlement, license)).getByRole('button').click();
  const editor = page.getByRole('form', { name: `Edit ${entitlement}` });
  await expect(editor).toBeVisible();
  return editor;
}

test.describe('editing the licence matrix', () => {
  test.beforeEach(async ({ page }) => {
    await installLicenseAppMocks(page, createLicenseMatrixEditModel());
  });

  test('edits each type in its cell, marks it, and keeps it until it is discarded', async ({
    page,
  }) => {
    await openMatrix(page);
    await expect(changes(page)).toHaveCount(0);

    // A BOOLEAN: one click. Starter v1 is published, so the change is for a
    // new draft of Starter.
    const cellOfSso = await cell(page, 'SSO', 'Starter');
    const sso = cellOfSso.getByRole('button').first();
    await sso.click();
    await expect(sso).toHaveAccessibleName(
      `Included, changed from Not included, ${NEW_DRAFT}`,
    );
    await expect(cellOfSso.locator('[data-slot="unsaved-mark"]')).toBeVisible();

    // A NUMBER: a hard limit in place of a soft one.
    const seatsEditor = await openEditor(page, 'Seats', 'Pro');
    await expect(
      seatsEditor.getByRole('textbox', { name: 'Limit' }),
    ).toHaveValue('50');
    await seatsEditor.getByRole('textbox', { name: 'Limit' }).fill('80');
    await seatsEditor.getByRole('button', { name: 'Hard' }).click();
    await seatsEditor.getByRole('button', { name: 'Apply' }).click();
    await expect(seatsEditor).toBeHidden();
    await expect(await cell(page, 'Seats', 'Pro')).toHaveAccessibleName(
      `80, changed from 50, soft limit +20%, ${NEW_DRAFT}`,
    );

    // A CONFIG: JSON in the form's JSON field, which refuses what is not an
    // object, under the field.
    const brandingEditor = await openEditor(page, 'Branding', 'Pro');
    const code = brandingEditor.getByRole('textbox', {
      name: 'Configuration of Branding',
    });
    await expect(code).toBeVisible({ timeout: 30_000 });
    await code.fill('[1]');
    await expect(
      brandingEditor.getByText('A configuration is a JSON object', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      brandingEditor.getByRole('button', { name: 'Apply' }),
    ).toBeDisabled();
    await code.fill('{"theme": "light"}');
    await brandingEditor.getByRole('button', { name: 'Apply' }).click();
    await expect(brandingEditor).toBeHidden();
    await expect(await cell(page, 'Branding', 'Pro')).toHaveAccessibleName(
      `{"theme":"light"}, changed from {"theme":"dark"}, ${NEW_DRAFT}`,
    );

    await expect(changes(page)).toContainText(
      '3 unsaved changes on 2 license versions',
    );

    // The buffer outlasts a change of the URL: the draft of Starter shown in
    // place of v1, the search. A change in a draft column goes to that draft.
    await page.getByRole('button', { name: 'v2 draft →' }).click();
    await expect(page).toHaveURL(/versions=starter%3Astarter-v2/);
    const draftEditor = await openEditor(page, 'Seats', 'Starter');
    await draftEditor.getByRole('button', { name: 'Unlimited' }).click();
    await draftEditor.getByRole('button', { name: 'Apply' }).click();
    await expect(await cell(page, 'Seats', 'Starter')).toHaveAccessibleName(
      'Unlimited, changed from 20, not saved',
    );
    await page
      .getByRole('searchbox', { name: 'Search an entitlement' })
      .fill('seats');
    await expect(page.getByRole('rowheader', { name: 'SSO' })).toHaveCount(0);
    await expect(changes(page)).toContainText(
      '4 unsaved changes on 3 license versions',
    );
    await page
      .getByRole('searchbox', { name: 'Search an entitlement' })
      .fill('');
    await page
      .getByRole('combobox', { name: 'Version of Starter shown' })
      .click();
    await page.getByRole('option', { name: /v1/ }).click();
    await expect(
      (await cell(page, 'SSO', 'Starter')).getByRole('button').first(),
    ).toHaveAccessibleName(`Included, changed from Not included, ${NEW_DRAFT}`);

    // Undo one cell from its editor.
    const undo = await openEditor(page, 'Seats', 'Pro');
    await undo.getByRole('button', { name: 'Undo the change' }).click();
    await expect(await cell(page, 'Seats', 'Pro')).toHaveAccessibleName(
      '50, soft limit +20%',
    );
    await expect(changes(page)).toContainText('3 unsaved changes');

    // Discard asks first; keeping keeps everything.
    await changes(page).getByRole('button', { name: 'Discard' }).click();
    await expect(discardDialog(page)).toContainText(
      'Discard 3 unsaved changes?',
    );
    await discardDialog(page)
      .getByRole('button', { name: 'Keep editing' })
      .click();
    await expect(changes(page)).toContainText('3 unsaved changes');

    await changes(page).getByRole('button', { name: 'Discard' }).click();
    await discardDialog(page).getByRole('button', { name: 'Discard' }).click();
    await expect(changes(page)).toHaveCount(0);
    await expect(
      (await cell(page, 'SSO', 'Starter')).getByRole('button').first(),
    ).toHaveAccessibleName('Not included');
    await expect(await cell(page, 'Branding', 'Pro')).toHaveAccessibleName(
      '{"theme":"dark"}',
    );
  });

  test('asks before the List view or another page drops the changes', async ({
    page,
  }) => {
    // In-app, so that Back is the router's and not a document load.
    await page.goto('/catalog/licenses');
    await new LicensesListDriver(page).openMatrix();
    await (
      await cell(page, 'SSO', 'Starter')
    )
      .getByRole('button')
      .first()
      .click();
    await expect(changes(page)).toContainText('1 unsaved change');

    // The List view: kept.
    await new LicensesListDriver(page).openList();
    await expect(discardDialog(page)).toBeVisible();
    await discardDialog(page)
      .getByRole('button', { name: 'Keep editing' })
      .click();
    await expect(page).toHaveURL(/view=matrix/);
    await expect(changes(page)).toContainText('1 unsaved change');

    // The browser's Back, to the List view it came from: kept as well.
    await page.goBack();
    await expect(discardDialog(page)).toBeVisible();
    await discardDialog(page)
      .getByRole('button', { name: 'Keep editing' })
      .click();
    await expect(page).toHaveURL(/view=matrix/);

    // Another page, the version of a column: discarded, then left.
    await columnHeads(page)
      .filter({ hasText: 'Pro' })
      .getByRole('link')
      .first()
      .click();
    await expect(discardDialog(page)).toBeVisible();
    await discardDialog(page).getByRole('button', { name: 'Discard' }).click();
    await expect(page).toHaveURL(/\/catalog\/licenses\/pro$/);
  });

  test('offers only the note on a combined entitlement or an archived version', async ({
    page,
  }) => {
    await openMatrix(page);
    // No version grants a combined entitlement: its note alone is edited.
    await (await cell(page, 'Capacity', 'Pro')).getByRole('button').click();
    const capacity = page.getByRole('form', { name: 'Note on Capacity' });
    await expect(capacity.getByRole('textbox')).toHaveAccessibleName(
      'Note on Capacity',
    );
    await expect(
      capacity.getByRole('button', { name: 'To decide' }),
    ).toHaveCount(0);
    await capacity.getByRole('button', { name: 'Cancel' }).click();
    await expect(capacity).toBeHidden();

    await page.getByRole('button', { name: '2 licenses' }).click();
    await page.getByRole('menuitemcheckbox', { name: /Legacy/ }).click();
    await page.keyboard.press('Escape');
    await expect(await cell(page, 'Seats', 'Legacy')).toHaveAccessibleName('3');
    await (await cell(page, 'Seats', 'Legacy')).getByRole('button').click();
    const legacy = page.getByRole('form', { name: 'Note on Seats' });
    await expect(legacy).toBeVisible();
    await expect(legacy.getByRole('textbox', { name: 'Limit' })).toHaveCount(0);
  });

  test('a session that may not update the licences reads the matrix and edits nothing', async ({
    page,
  }) => {
    await signInWithScopes(page, SESSION_SCOPES.reader);
    await openMatrix(page);

    await expect(await cell(page, 'Seats', 'Pro')).toHaveAccessibleName(
      '50, soft limit +20%',
    );
    await expect(
      matrix(page).getByRole('cell').getByRole('button'),
    ).toHaveCount(0);
  });
});
