import { devices, type Locator } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import {
  expectInside,
  expectNoHorizontalScroll,
  expectScrollsInside,
} from '../_support/assertions/layout';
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
  createLicenseMatrixModel,
  createLicenseMatrixNotesModel,
  createLicenseMatrixSaveModel,
  createPricedCatalogModel,
} from '../licenses/licenses.scenarios';

// The narrowest phone billing is checked at: narrower than the Pixel 5, which
// the rest of the mobile suite uses.
const WIDTH = 375;

test.use({ ...devices['Pixel 5'], viewport: { height: 812, width: WIDTH } });

/** The dialog is wholly on the screen: neither of its sides is cut off. */
async function expectWithinScreen(dialog: Locator) {
  const box = await dialog.boundingBox();

  expect(box).not.toBeNull();
  expect(box?.x).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(WIDTH);
}

test.describe('what a license version sells, on the narrowest phone', () => {
  test.beforeEach(async ({ page }) => {
    await installBillingAppMocks(page, createBillingStackModel());
    await installLicenseAppMocks(page, createPricedCatalogModel());
  });

  test('the Prices tab keeps the width of the screen, its table scrolling inside its card', async ({
    page,
  }) => {
    const prices = new LicensePricesDriver(page);

    await prices.goto('pro-v2', 'Pro');
    await prices.expectLabels([
      'Pro, monthly',
      'Pro, annual',
      'Traces, overage',
    ]);

    await expectNoHorizontalScroll(page, WIDTH);
    await expectScrollsInside(page.getByRole('table'));
    // What a row offers is still there, at the end of the row it belongs to.
    await expect(prices.deprecate('Traces, overage')).toBeAttached();
  });

  test('the actions of the Prices tab stay inside its card, on the version that offers the most', async ({
    page,
  }) => {
    const prices = new LicensePricesDriver(page);
    const preview = new LicensePreviewDriver(page);

    // A published version: the preview, the way to add a price and the way to a
    // new version. A page that does not scroll sideways does not say that one of
    // them is cut off by the card.
    await prices.goto('pro-v2', 'Pro');

    await expectInside(prices.card(), preview.openButton());
    await expectInside(prices.card(), prices.addPrice());
    await expectInside(prices.card(), prices.newVersion());
  });

  test('the overview, with its commercial terms and the editor of one, fits the screen', async ({
    page,
  }) => {
    const detail = new LicenseDetailDriver(page);
    const commercial = new LicenseCommercialDriver(page);

    await detail.goto('pro-v4', 'Pro');
    await expect(commercial.card()).toBeVisible();
    await expectNoHorizontalScroll(page, WIDTH);

    await commercial.open('Call-to-action URL');
    await expectWithinScreen(commercial.editor('Call-to-action URL'));
    await expectNoHorizontalScroll(page, WIDTH);
  });

  test('the drawer of a price fits the screen, with the picker of what it meters', async ({
    page,
  }) => {
    const drawer = new LicensePriceDrawerDriver(page);

    await page.goto('/catalog/licenses/pro-v4/prices?price=new');
    await drawer.expectOpen('New price');
    await drawer.chooseModel('Overage');
    await expect(drawer.picker()).toBeVisible();

    await expectWithinScreen(drawer.root());
    await expectNoHorizontalScroll(page, WIDTH);
  });

  test('the preview of an invoice fits the screen, its lines scrolling inside the dialog', async ({
    page,
  }) => {
    const prices = new LicensePricesDriver(page);
    const preview = new LicensePreviewDriver(page);

    await prices.goto('pro-v2', 'Pro');
    await preview.open();
    await preview.sample('Traces').fill('172345');
    await preview.run().click();
    await expect(preview.result()).toBeVisible();

    await expectWithinScreen(preview.dialog());
    await expectNoHorizontalScroll(page, WIDTH);
    await expectScrollsInside(preview.result().getByRole('table'));
  });
});

test.describe('the preview of an invoice with an instance, add-ons and a code, on the narrowest phone', () => {
  test('fits the screen', async ({ page }) => {
    const prices = new LicensePricesDriver(page);
    const preview = new LicensePreviewDriver(page);
    await new InstanceBillingDriver(page).freezeTime();
    await installPreviewWorld(page);

    await prices.goto('pro', 'Pro');
    await preview.open();
    await preview.source('An instance').click();
    await preview.chooseInstance('Initech Production (initech-prod)');
    await preview.addAddOn();
    await preview.chooseAddOn(0, 'Extra tokens · 2026', 2);
    await preview.voucher().fill('WELCOME-SPRING-2027');
    await preview.run().click();
    await expect(preview.result()).toBeVisible();

    await expectWithinScreen(preview.dialog());
    await expectNoHorizontalScroll(page, WIDTH);
    // The row of an add-on keeps its parts inside the dialog.
    await expectInside(preview.dialog(), preview.addOnRows().first());
  });
});

test.describe('the licence matrix, on the narrowest phone', () => {
  test('keeps the width of the screen, its grid scrolling inside its frame', async ({
    page,
  }) => {
    await installLicenseAppMocks(page, createLicenseMatrixModel());
    await page.goto('/catalog/licenses?view=matrix&all=starter');
    const grid = page.getByRole('table', {
      name: 'Licenses compared, entitlement by entitlement',
    });
    await expect(grid).toBeVisible();

    await expectNoHorizontalScroll(page, WIDTH);
    await expectScrollsInside(grid);
  });

  test('fits the review of the changes and the dialog of a new licence on the screen', async ({
    page,
  }) => {
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    const matrix = new LicenseMatrixDriver(page);
    await matrix.goto(2);

    await matrix.setLimit('Seats', 'Starter', '15');
    await matrix.openReview();
    // The sheet slides in from the side: its place is read once it is there.
    await expect
      .poll(async () => {
        const box = await matrix.review().boundingBox();
        return (box?.x ?? 0) + (box?.width ?? 0);
      })
      .toBeLessThanOrEqual(WIDTH);
    await expectWithinScreen(matrix.review());
    await expectNoHorizontalScroll(page, WIDTH);
    // From the keyboard: a click leaves the pointer where the button was, and
    // once the review is gone a row's link of the grid lies under it, which
    // the router preloads on hover: a page this spec does not mock.
    await matrix
      .review()
      .getByRole('button', { name: 'Keep editing' })
      .press('Enter');
    await expect(matrix.review()).toBeHidden();
    await expect(
      matrix.changes().getByRole('button', { name: 'Review changes' }),
    ).toBeFocused();

    await matrix.matrix().getByRole('button', { name: 'New license' }).click();
    await expect(matrix.newLicenseDialog()).toBeVisible();
    await expectWithinScreen(matrix.newLicenseDialog());
    await expectNoHorizontalScroll(page, WIDTH);
  });

  test('fits the editor of a cell, its four choices and its note, on the screen', async ({
    page,
  }) => {
    await installLicenseAppMocks(page, createLicenseMatrixNotesModel());
    const matrix = new LicenseMatrixDriver(page);
    await matrix.goto(2);
    await page.getByRole('button', { name: 'v2 draft →' }).click();
    await expect(matrix.columnHead('Starter')).toContainText('1 to decide');

    const editor = await matrix.openEditor('Exports', 'Starter');
    await expect(
      editor.getByRole('button', { name: 'To decide' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expectWithinScreen(editor);
    await expectNoHorizontalScroll(page, WIDTH);
  });
  // A phone with its keyboard open leaves the editor a third of its height:
  // the tallest editors scroll inside their popover, down to Apply.
  test('keeps Apply of the soft-limit and configuration editors reachable with the keyboard open', async ({
    page,
  }) => {
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    const matrix = new LicenseMatrixDriver(page);
    await matrix.goto(2);
    await page.setViewportSize({ height: 420, width: WIDTH });

    for (const entitlement of ['Seats', 'Branding']) {
      const editor = await matrix.openEditor(entitlement, 'Pro');
      if (entitlement === 'Seats') {
        // Soft, with its overage: the number editor at its tallest.
        await expect(
          editor.getByRole('textbox', { name: /Overage/ }),
        ).toBeVisible();
      } else {
        // The JSON editor is fetched when first drawn, and is taller than the
        // placeholder it replaces: the editor at its full height first.
        await expect(
          editor.getByRole('textbox', { name: 'Configuration of Branding' }),
        ).toBeVisible();
      }
      const popover = page.locator('[data-slot="popover-content"][data-open]');
      const box = await popover.boundingBox();
      expect(box).not.toBeNull();
      expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(420);

      const apply = editor.getByRole('button', { name: 'Apply' });
      // The popover may still be placed or measured once more after a
      // scroll: scroll again until Apply is in view.
      await expect(async () => {
        await apply.scrollIntoViewIfNeeded();
        await expect(apply).toBeInViewport({ timeout: 1_000 });
      }).toPass();
      await expectWithinScreen(popover);
      await editor.getByRole('button', { name: 'Cancel' }).click();
      await expect(editor).toBeHidden();
    }
  });
});
