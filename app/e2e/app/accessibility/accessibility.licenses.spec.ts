import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import { expectNoAccessibilityViolations } from '../_support/assertions/accessibility';
import { expectFocusTrapped } from '../_support/assertions/focus';
import { LicenseCommercialDriver } from '../_support/drivers/license-commercial.driver';
import { LicenseDetailDriver } from '../_support/drivers/license-detail.driver';
import { LicenseMatrixDriver } from '../_support/drivers/license-matrix.driver';
import { InstanceBillingDriver } from '../_support/drivers/instance-billing.driver';
import { LicensePreviewDriver } from '../_support/drivers/license-preview.driver';
import { LicensePriceDrawerDriver } from '../_support/drivers/license-price-drawer.driver';
import { LicensePricesDriver } from '../_support/drivers/license-prices.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { createBillingStackModel } from '../billing/billing.scenarios';
import { installPreviewWorld } from '../licenses/licenses.preview-world';
import {
  createDraftPricesModel,
  createLicenseMatrixModel,
  createLicenseMatrixNotesModel,
  createLicenseMatrixSaveModel,
  createPricedCatalogModel,
} from '../licenses/licenses.scenarios';

// What a version sells, as a person meets it: the Prices tab, the card of its
// commercial terms, and every dialog that opens over them. Each dialog must be
// free of violations, keep the focus inside while it is open, and close on
// Escape.

/** A dialog that is open: no violation on the page, the focus held, closed by Escape. */
async function expectDialogAccessible(page: Page, dialog: Locator) {
  await expectNoAccessibilityViolations(page);
  await expectFocusTrapped(page, dialog);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
}

/**
 * Switches the console to the light theme. It starts dark, and the tokens of the
 * other theme are the ones under the root class that is left off. Elements
 * transition their colors, which axe would read half-way: it waits for them.
 */
async function useLightTheme(page: Page) {
  await page.evaluate(async () => {
    document.documentElement.classList.remove('dark');
    // Only the transitions: an animation that loops, a spinner, never finishes.
    await Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation instanceof CSSTransition)
        .map((animation) => animation.finished.catch(() => undefined)),
    );
  });
}

test.describe('accessibility of what a license version sells', () => {
  test.beforeEach(async ({ page }) => {
    await installBillingAppMocks(page, createBillingStackModel());
  });

  test('the Prices tab has no WCAG A/AA violations', async ({ page }) => {
    const prices = new LicensePricesDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());

    await prices.goto('pro-v2', 'Pro');
    await prices.expectLabels([
      'Pro, monthly',
      'Pro, annual',
      'Traces, overage',
    ]);

    await expectNoAccessibilityViolations(page);
  });

  test('the Prices tab has none in the light theme either, where the muted text is another color', async ({
    page,
  }) => {
    const prices = new LicensePricesDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());

    await prices.goto('pro-v2', 'Pro');
    await prices.expectLabels([
      'Pro, monthly',
      'Pro, annual',
      'Traces, overage',
    ]);
    await useLightTheme(page);

    await expectNoAccessibilityViolations(page);
  });

  test('the drawer of a new price has none in the light theme either', async ({
    page,
  }) => {
    const drawer = new LicensePriceDrawerDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());

    await page.goto('/catalog/licenses/pro-v4/prices?price=new');
    await drawer.expectOpen('New price');
    await drawer.chooseModel('Overage');
    await expect(drawer.picker()).toBeVisible();
    await useLightTheme(page);

    await expectNoAccessibilityViolations(page);
  });

  test('the Prices tab of a version with no price has none either', async ({
    page,
  }) => {
    const prices = new LicensePricesDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());

    await prices.goto('pro-v4', 'Pro');
    await expect(
      page.getByText('This version has no price yet.'),
    ).toBeVisible();

    await expectNoAccessibilityViolations(page);
  });

  test('the overview, with its commercial terms, has no WCAG A/AA violations', async ({
    page,
  }) => {
    const detail = new LicenseDetailDriver(page);
    const commercial = new LicenseCommercialDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());

    await detail.goto('pro-v4', 'Pro');
    await expect(commercial.card()).toBeVisible();

    await expectNoAccessibilityViolations(page);
  });

  test('the editor of a commercial term has no WCAG A/AA violations, and Escape closes it', async ({
    page,
  }) => {
    const detail = new LicenseDetailDriver(page);
    const commercial = new LicenseCommercialDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());

    await detail.goto('pro-v4', 'Pro');
    await commercial.open('Free trial');

    await expectNoAccessibilityViolations(page);
    await page.keyboard.press('Escape');
    await expect(commercial.editor('Free trial')).toHaveCount(0);
  });

  test('the drawer of a new price is accessible, with the picker of what it meters', async ({
    page,
  }) => {
    const drawer = new LicensePriceDrawerDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());

    await page.goto('/catalog/licenses/pro-v4/prices?price=new');
    await drawer.expectOpen('New price');
    await drawer.chooseModel('Usage-based');
    // The stocks the version grants are listed, disabled, beside the flows.
    await expect(drawer.picker()).toBeVisible();
    await expect(drawer.stockHint()).toBeVisible();

    await expectDialogAccessible(page, drawer.root());
  });

  test('the drawer of an existing price is accessible', async ({ page }) => {
    const drawer = new LicensePriceDrawerDriver(page);
    await installLicenseAppMocks(page, createDraftPricesModel());

    await page.goto('/catalog/licenses/pro-v4/prices?price=price-1-base');
    await drawer.expectOpen('Edit price');
    await expect(drawer.amount()).toHaveValue('39.00');

    await expectDialogAccessible(page, drawer.root());
  });

  test('the confirmation of a deprecation is accessible', async ({ page }) => {
    const prices = new LicensePricesDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());

    await prices.goto('pro-v2', 'Pro');
    await prices.deprecate('Traces, overage').click();
    await expect(prices.deprecateDialog()).toBeVisible();

    await expectDialogAccessible(page, prices.deprecateDialog());
  });

  test('the preview of an invoice is accessible, with the invoice it composed', async ({
    page,
  }) => {
    const prices = new LicensePricesDriver(page);
    const preview = new LicensePreviewDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());

    await prices.goto('pro-v2', 'Pro');
    await preview.open();
    await preview.sample('Traces').fill('172345');
    await preview.run().click();
    await expect(preview.result()).toBeVisible();

    await expectDialogAccessible(page, preview.dialog());
  });
});

// The preview, when it is given an instance, add-ons and a code, on the world that has them.
test.describe('accessibility of the preview of an invoice with an instance, add-ons and a code', () => {
  test('has no violation, with the invoice it composed', async ({ page }) => {
    const prices = new LicensePricesDriver(page);
    const preview = new LicensePreviewDriver(page);
    await new InstanceBillingDriver(page).freezeTime();
    await installPreviewWorld(page);

    await prices.goto('pro', 'Pro');
    await preview.open();
    await preview.source('An instance').click();
    await preview.chooseInstance('Initech Production (initech-prod)');
    await preview.addAddOn();
    await preview.chooseAddOn(0, 'Extra tokens · 2026');
    await preview.voucher().fill('WELCOME-SPRING-2027');
    await preview.run().click();
    await expect(preview.result()).toBeVisible();

    await expectDialogAccessible(page, preview.dialog());
  });
});

// The matrix of the licences: a table read by row and column, its heads and
// its first column pinned, in both themes.
test.describe('accessibility of the licence matrix', () => {
  test.beforeEach(async ({ page }) => {
    await installLicenseAppMocks(page, createLicenseMatrixModel());
    await page.goto('/catalog/licenses?view=matrix');
    await expect(
      page.getByRole('table', {
        name: 'Licenses compared, entitlement by entitlement',
      }),
    ).toBeVisible();
  });

  test('has no WCAG A/AA violations', async ({ page }) => {
    await expectNoAccessibilityViolations(page);
  });

  test('has none in the light theme either', async ({ page }) => {
    await useLightTheme(page);
    await expectNoAccessibilityViolations(page);
  });
});

// Editing and saving the matrix: the editor a cell opens, a cell marked as
// changed and the line that counts the changes, a combined entitlement's
// total moved by an edit of its source, the review with a conflict
// and a draft choice, the question before a discard, and the dialog of a new
// licence. Each dialog is free of violations, holds the focus and closes on
// Escape.
test.describe('accessibility of editing and saving the licence matrix', () => {
  let matrix: LicenseMatrixDriver;

  test.beforeEach(async ({ page }) => {
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    matrix = new LicenseMatrixDriver(page);
    await matrix.goto(2);
  });

  /** The popover a cell opens, around its form. */
  const cellEditor = (page: Page, entitlement: string) =>
    page
      .getByRole('dialog')
      .filter({ has: page.getByRole('form', { name: `Edit ${entitlement}` }) });

  test('the editor of a number, beside a marked cell and the line of changes', async ({
    page,
  }) => {
    await matrix.setLimit('Seats', 'Pro', '80');
    await expect(matrix.changes()).toBeVisible();
    await (await matrix.cell('Exports', 'Pro')).getByRole('button').click();
    await page.getByRole('button', { name: 'Limit', exact: true }).click();
    await page.getByRole('button', { name: 'Soft', exact: true }).click();

    await expectDialogAccessible(page, cellEditor(page, 'Exports'));
  });

  test('the editor of a configuration, in its JSON field', async ({ page }) => {
    await (await matrix.cell('Branding', 'Pro')).getByRole('button').click();
    const editor = cellEditor(page, 'Branding');
    await page
      .getByRole('button', { name: 'Configuration', exact: true })
      .click();
    await expect(
      editor.getByRole('textbox', { name: 'Configuration of Branding' }),
    ).toBeVisible();

    await expectDialogAccessible(page, editor);
  });

  test('the review, with a cell saved meanwhile and a draft to continue', async ({
    page,
  }) => {
    await matrix.setLimit('Seats', 'Pro', '80');
    await matrix.setLimit('Seats', 'Starter', '15');
    await page.evaluate(() =>
      fetch('/api/licenses/pro/entitlements/seats', {
        body: JSON.stringify({
          limitCapExceededOveragePercent: 0,
          value: { type: 'number', value: 70 },
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'PUT',
      }),
    );
    await matrix.openReview();
    await expect(matrix.review().getByRole('alert')).toBeVisible();
    await expect(
      matrix.reviewed('Starter').getByRole('group', {
        name: 'Where the changes to Starter go',
      }),
    ).toBeVisible();

    await expectDialogAccessible(page, matrix.review());
  });

  test('a combined entitlement’s total, moved by an unsaved edit of its source', async ({
    page,
  }) => {
    await matrix.setLimit('Seats', 'Starter', '7');
    const capacity = await matrix.cell('Capacity', 'Starter');
    await expect(capacity).toHaveAccessibleName(
      '10.5 units, computed from its sources: 1.5 × Seats (7) Reads unsaved changes of its sources; saved: 15 units.',
    );
    await expect(
      capacity.locator('[data-slot="follows-unsaved-mark"]'),
    ).toBeVisible();

    await expectNoAccessibilityViolations(page);
    await useLightTheme(page);
    await expectNoAccessibilityViolations(page);
  });

  test('the question before the changes are discarded', async ({ page }) => {
    await matrix.setLimit('Seats', 'Pro', '80');
    await matrix.changes().getByRole('button', { name: 'Discard' }).click();

    await expectDialogAccessible(page, page.getByRole('alertdialog'));
  });

  test('the dialog of a new licence', async ({ page }) => {
    await matrix.matrix().getByRole('button', { name: 'New license' }).click();
    await expect(matrix.newLicenseDialog()).toBeVisible();

    await expectDialogAccessible(page, matrix.newLicenseDialog());
  });
});

// The notes of the matrix: a cell with a note, a cell to decide and the head
// that counts them, in both themes; the editor of a BOOLEAN, opened from the
// button beside its toggle, with "to decide" and the note; and the editor of
// a cell whose note alone is edited.
test.describe('accessibility of the notes of the licence matrix', () => {
  let matrix: LicenseMatrixDriver;

  test.beforeEach(async ({ page }) => {
    await installLicenseAppMocks(page, createLicenseMatrixNotesModel());
    matrix = new LicenseMatrixDriver(page);
    await matrix.goto(2);
    await page.getByRole('button', { name: 'v2 draft →' }).click();
    await expect(matrix.columnHead('Starter')).toContainText('1 to decide');
  });

  /** The popover a cell opens, around its form. */
  const cellEditor = (page: Page, entitlement: string) =>
    page.getByRole('dialog').filter({ has: matrix.editor(entitlement) });

  test('has no WCAG A/AA violations, with notes and a cell to decide', async ({
    page,
  }) => {
    await expectNoAccessibilityViolations(page);
  });

  test('has none in the light theme either', async ({ page }) => {
    await useLightTheme(page);
    await expectNoAccessibilityViolations(page);
  });

  test('the editor of a BOOLEAN, to decide and with a note', async ({
    page,
  }) => {
    const editor = await matrix.openEditor('SSO', 'Starter');
    await editor.getByRole('button', { name: 'To decide' }).click();
    await editor
      .getByRole('textbox', { name: 'Note on SSO' })
      .fill('Which tier keeps it?');

    await expectDialogAccessible(page, cellEditor(page, 'SSO'));
  });

  test('the editor of a note alone, on a combined entitlement', async ({
    page,
  }) => {
    await matrix.openEditor('Capacity', 'Starter');

    await expectDialogAccessible(page, cellEditor(page, 'Capacity'));
  });
});
