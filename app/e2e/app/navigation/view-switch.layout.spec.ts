import { expect, type Locator, type Page } from '@playwright/test';
import { test } from '../_support/app-test';
import { startInLanguage } from '../_support/language';
import { CustomersWatchDriver } from '../_support/drivers/customers-watch.driver';
import { FeatureFlagsListDriver } from '../_support/drivers/feature-flags-list.driver';
import { LicensesListDriver } from '../_support/drivers/licenses-list.driver';
import { installMswMocks } from '../_support/mocks/install-app-mocks';
import { installAiWorldMocks } from '../_support/mocks/install-ai-app-mocks';
import { installDashboardAppMocks } from '../_support/mocks/install-dashboard-app-mocks';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installFeatureFlagAppMocks } from '../_support/mocks/install-feature-flag-app-mocks';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { createAiWorldModels } from '../ai/ai.scenarios';
import { createDashboardReadModel } from '../dashboard/dashboard.scenarios';
import {
  createRolloutCalendarFeatureFlagsModel,
  ROLLOUT_CALENDAR_NOW,
} from '../feature-flags/feature-flags.scenarios';
import {
  createSignalsBillingModel,
  createSignalsDashboardModel,
  createSignalsInstancesModel,
  SIGNALS_NOW,
} from '../instances/instances.signals.scenarios';
import { createLicenseMatrixModel } from '../licenses/licenses.scenarios';

// The pages that choose between views with the view switch (Customers, Licenses, Feature
// Flags) keep their toolbar where it is when the view changes: the same top edge, the same
// switch and primary button, and the same gap to what is under the toolbar, which is the
// one gap of the list pages. Measured with bounding boxes, in pixels.

test.use({ viewport: { height: 900, width: 1440 } });

/** The gap between the toolbar and what is under it, of every list page. */
const GAP = 16;

type Box = { height: number; width: number; x: number; y: number };

const box = async (locator: Locator): Promise<Box> => {
  const found = await locator.boundingBox();
  expect(found, 'not on the page').not.toBeNull();

  return found as Box;
};

/**
 * Each period of the control has a tooltip, opened on hover and on the focus of its button,
 * and its text is also the description of the button for a screen reader: the window really
 * read for the selected period, and what it reads (the days, with no date) for a period that
 * is not loaded.
 */
async function expectPeriodTooltips(page: Page) {
  const group = page.getByRole('group', {
    name: /Period read for the standing/,
  });
  const selected = group.getByRole('button', { name: '30 days' });
  const other = group.getByRole('button', { name: '7 days' });
  const window = /Reports and reads from Sep 8, 2026/;
  const days = /Reports and reads over the last 7 days/;
  await expect(selected).toHaveAccessibleDescription(window);
  await expect(other).toHaveAccessibleDescription(days);
  await expect(page.getByRole('tooltip')).toHaveCount(0);

  await selected.hover();
  await expect(
    page.getByRole('tooltip').filter({ hasText: window }),
  ).toHaveCount(1);
  await other.hover();
  await expect(page.getByRole('tooltip').filter({ hasText: days })).toHaveCount(
    1,
  );
  await page.mouse.move(0, 0);
  await expect(page.getByRole('tooltip')).toHaveCount(0);

  // Reached from the keyboard, as a keyboard user does (a button focused after a click is not
  // focus-visible, and opens nothing): one tab stop in the group, then the arrows.
  await selected.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Home');
  await expect(other).toBeFocused();
  await expect(page.getByRole('tooltip').filter({ hasText: days })).toHaveCount(
    1,
  );
  await page.keyboard.press('ArrowRight');
  await expect(selected).toBeFocused();
  await expect(
    page.getByRole('tooltip').filter({ hasText: window }),
  ).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
}

/** The period control is as tall as the controls beside it on the toolbar line, edge to edge. */
async function expectPeriodAlignedWithColumns(page: Page) {
  const columns = await box(
    page.getByRole('button', { name: /^(Columns|Colonnes)/ }),
  );
  const period = await box(
    page.getByRole('group', { name: /Period read for the standing/ }),
  );
  const search = await box(
    page.locator('[data-slot="filter-table-toolbar"] input').first(),
  );

  expect(period.y).toBeCloseTo(columns.y, 0);
  expect(period.height).toBeCloseTo(columns.height, 0);
  expect(period.y).toBeCloseTo(search.y, 0);
  expect(period.height).toBeCloseTo(search.height, 0);
}

/** What a view says of where its toolbar is: its top, the switch, the primary button, the gap under it. */
async function layoutOf(page: Page, primary: Locator) {
  const toolbar = page.locator('[data-slot="filter-table-toolbar"]').first();
  const group = page.getByRole('group', {
    name: /(Customers|Licenses|Feature flags) view|Affichage des feature flags/,
  });
  const toolbarBox = await box(toolbar);
  const below = await box(toolbar.locator('xpath=following-sibling::*[1]'));

  return {
    gap: below.y - (toolbarBox.y + toolbarBox.height),
    primary: await box(primary),
    switch: await box(group),
    toolbarTop: toolbarBox.y,
  };
}

test.describe('the pages with a view switch keep their toolbar in place', () => {
  for (const [width, language] of [
    [1440, 'en'],
    [1280, 'en'],
    [1440, 'fr'],
    [1280, 'fr'],
  ] as const) {
    test(
      'Feature Flags: all three views keep every toolbar box and the 16 px gap at ' +
        width +
        ' px in ' +
        language,
      async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await startInLanguage(page, language);
        await page.clock.setFixedTime(new Date(ROLLOUT_CALENDAR_NOW));
        await installFeatureFlagAppMocks(
          page,
          createRolloutCalendarFeatureFlagsModel(),
        );
        const flags = new FeatureFlagsListDriver(page);
        await flags.goto();
        const primary = page.getByRole('link', {
          name: /^(New Feature Flag|Nouveau Feature Flag)$/,
        });
        await expect(
          page.getByRole('group', {
            name: /Evaluation period|Période des évaluations/,
          }),
        ).toBeVisible();
        await expect(
          page.getByRole('button', { name: /^(Columns|Colonnes)/ }),
        ).toBeVisible();
        const table = await layoutOf(page, primary);
        expect(
          (await box(page.locator('[data-slot="filter-table-toolbar"]')))
            .height,
        ).toBe(40);
        await page
          .getByRole('button', { name: /^(List|Liste)$/, exact: true })
          .click();
        await expect(
          page.getByTestId('feature-flag-card').first(),
        ).toBeVisible();
        const list = await layoutOf(page, primary);
        expect(list).toEqual(table);
        await expect(
          page.getByRole('group', {
            name: /Evaluation period|Période des évaluations/,
          }),
        ).toBeVisible();
        await expect(
          page.getByRole('button', { name: /^(Columns|Colonnes)/ }),
        ).toBeVisible();
        await page
          .getByRole('button', { name: /^(Calendar|Calendrier)$/, exact: true })
          .click();
        await expect(page.getByTestId('rollout-calendar')).toBeVisible();
        const calendar = await layoutOf(page, primary);
        expect(calendar).toEqual(table);
        expect(table.gap).toBe(GAP);
        await expect(
          page.getByRole('group', {
            name: /Evaluation period|Période des évaluations/,
          }),
        ).toHaveCount(0);
        await expect(
          page.getByRole('button', { name: /^(Columns|Colonnes)/ }),
        ).toHaveCount(0);
        await expect(
          page.locator('[data-slot="filter-table-controls"] [data-signal]'),
        ).toHaveCount(0);
        await expect(
          page.locator('[data-testid^="rollout-count-"]'),
        ).toHaveCount(3);
      },
    );
  }

  test('Customers: the table and the customers to watch have the toolbar, the switch and "New Customer" in the same place, and the same gap as Feature Flags', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date(SIGNALS_NOW));
    await installInstanceAppMocks(page, createSignalsInstancesModel());
    await installBillingAppMocks(page, createSignalsBillingModel());
    await installMswMocks(page, 'dashboard', createSignalsDashboardModel());
    await page.goto('/customers');
    const watch = new CustomersWatchDriver(page);
    await expect(watch.viewButton('table')).toBeVisible();
    const primary = page.getByRole('link', { name: 'New Customer' });
    const table = await layoutOf(page, primary);

    await watch.choose('watch');
    await watch.expectLoaded();
    await expect(page.getByTestId('customer-level-act')).toBeVisible();
    await expect(page.getByTestId('standing-window')).toHaveText(
      /Reports and reads from/,
    );
    const toWatch = await layoutOf(page, primary);

    expect(toWatch).toEqual(table);
    expect(table.gap).toBe(GAP);
    // The period control is on the toolbar's line, after the search and Columns, and not a
    // block of its own: under the toolbar there is the stack of the counts, then the table.
    const toolbar = await box(
      page.locator('[data-slot="filter-table-toolbar"]'),
    );
    const search = await box(page.getByRole('textbox', { name: 'Customer' }));
    const period = await box(
      page
        .locator('[data-slot="filter-table-toolbar"]')
        .getByRole('group', { name: /Period read for the standing/ }),
    );
    expect(period.x).toBeGreaterThan(search.x + search.width);
    expect(period.y).toBeGreaterThanOrEqual(toolbar.y);
    expect(period.y + period.height).toBeLessThanOrEqual(
      toolbar.y + toolbar.height,
    );
    const controls = await box(
      page.locator('[data-slot="filter-table-controls"]'),
    );
    const rows = await box(page.locator('[data-slot="filter-table-content"]'));
    expect(controls.y - (toolbar.y + toolbar.height)).toBe(GAP);
    expect(rows.y - (controls.y + controls.height)).toBe(GAP);
    expect(toolbar.height).toBe(40);
    expect(period.width).toBeLessThan(260);
    await expectPeriodAlignedWithColumns(page);
    await expectPeriodTooltips(page);
  });

  test('Licenses: the list and the matrix have the toolbar, the switch and "New License" in the same place, and the same gap as Feature Flags', async ({
    page,
  }) => {
    await installLicenseAppMocks(page, createLicenseMatrixModel());
    await page.goto('/catalog/licenses');
    const licenses = new LicensesListDriver(page);
    await licenses.expectLoaded();
    const primary = page.getByRole('link', { name: 'New License' });
    const list = await layoutOf(page, primary);

    await licenses.openMatrix();
    await expect(
      page.getByRole('table', {
        name: 'Licenses compared, entitlement by entitlement',
      }),
    ).toBeVisible();
    const matrix = await layoutOf(page, primary);

    expect(matrix).toEqual(list);
    expect(list.gap).toBe(GAP);
  });

  test('Instances: the counts, the toolbar and the table are one gap apart, with the period control on the toolbar line', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date(SIGNALS_NOW));
    await installInstanceAppMocks(page, createSignalsInstancesModel());
    await installBillingAppMocks(page, createSignalsBillingModel());
    await installMswMocks(page, 'dashboard', createSignalsDashboardModel());
    await page.goto('/customers/instances');
    await expect(page.getByTestId('instance-signal-expired')).toBeVisible();
    // The window is read: the control has its description, and nothing moves any more.
    await expect(page.getByTestId('standing-window')).toHaveText(
      /Reports and reads from/,
    );

    const controls = await box(
      page.locator('[data-slot="filter-table-controls"]'),
    );
    const toolbar = await box(
      page.locator('[data-slot="filter-table-toolbar"]'),
    );
    const table = await box(page.locator('[data-slot="filter-table-content"]'));
    const search = await box(page.getByRole('textbox', { name: 'Name' }));
    const period = await box(
      page
        .locator('[data-slot="filter-table-toolbar"]')
        .getByRole('group', { name: /Period read for the standing/ }),
    );

    expect(toolbar.y - (controls.y + controls.height)).toBe(GAP);
    expect(table.y - (toolbar.y + toolbar.height)).toBe(GAP);
    // After the search, on the same line, taking only its own width: the sentence is a
    // tooltip of the control, not a text beside it.
    expect(period.x).toBeGreaterThan(search.x + search.width);
    expect(period.y + period.height).toBeLessThanOrEqual(
      toolbar.y + toolbar.height,
    );
    expect(period.width).toBeLessThan(260);
    await expectPeriodAlignedWithColumns(page);
    await expectPeriodTooltips(page);
  });

  test('AI pricing: the status choice is as tall as the search field beside it, edge to edge, with the same corners', async ({
    page,
  }) => {
    await installAiWorldMocks(page, createAiWorldModels());
    await page.goto('/ai/pricing');
    const status = page.getByRole('group', { name: 'Model status' });
    await expect(status).toBeVisible();
    const search = page.getByRole('searchbox', { name: /Search models/ });

    const group = await box(status);
    const field = await box(
      search.locator('xpath=ancestor::*[@data-slot="input-group"][1]'),
    );
    expect(group.y).toBeCloseTo(field.y, 0);
    expect(group.height).toBeCloseTo(field.height, 0);
    const radii = await Promise.all([
      status.evaluate(
        (element) => getComputedStyle(element).borderTopLeftRadius,
      ),
      search
        .locator('xpath=ancestor::*[@data-slot="input-group"][1]')
        .evaluate((element) => getComputedStyle(element).borderTopLeftRadius),
    ]);
    expect(radii[0]).toBe(radii[1]);
  });

  test('Dashboard: the period control is the shared one, at the height of the buttons of a page header', async ({
    page,
  }) => {
    await installDashboardAppMocks(page, createDashboardReadModel());
    await page.goto('/dashboard');
    const period = page.getByRole('group', { name: 'Period' });
    await expect(period).toBeVisible();

    // The default size of a button, as the header actions of the other pages are.
    expect((await box(period)).height).toBe(36);
    await expect(
      period.getByRole('button', { name: '30 days' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await period.getByRole('button', { name: '30 days' }).hover();
    await expect(page.getByRole('tooltip')).toContainText(
      /Reports and reads from/,
    );
  });
});
