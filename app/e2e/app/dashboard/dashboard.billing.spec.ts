import type { Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import { startInLanguage } from '../_support/language';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installConnectorAppMocks } from '../_support/mocks/install-connector-app-mocks';
import { installDashboardAppMocks } from '../_support/mocks/install-dashboard-app-mocks';
import { ConnectorAppModel } from '../_support/model/connector-app-model';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import {
  createDashboardBillingModel,
  createDashboardReadModel,
} from './dashboard.scenarios';

async function installShop(page: Page) {
  await installDashboardAppMocks(page, createDashboardReadModel());
  await installBillingAppMocks(page, createDashboardBillingModel());
}

const tab = (page: Page, name: RegExp) =>
  page.getByRole('main').getByRole('link', { name });

/** The number beside the label of a tab, and the one on the card it opens. */
async function expectCountOfTabIsTheCards(page: Page, name: RegExp) {
  await tab(page, name).click();
  await expect(tab(page, name)).toHaveAttribute('aria-current', 'page');
  const count = (await tab(page, name).textContent())?.match(/\d+/)?.[0];
  await expect(
    page.getByTestId('dashboard-attention').getByText(`${count} items`),
  ).toBeVisible();
}

test.describe('dashboard billing', () => {
  test('says what is late or held, the invoices behind it and the trials about to end', async ({
    page,
  }) => {
    await installShop(page);
    await page.goto('/dashboard');
    await tab(page, /^Billing/).click();

    await expect(page).toHaveURL(/\/dashboard\?view=billing$/);
    const attention = page.getByTestId('dashboard-attention');
    await expect(attention.getByText('1 invoice is overdue')).toBeVisible();
    await expect(
      attention.getByText('1 subscription is past due'),
    ).toBeVisible();
    await expect(attention.getByText('1 invoice is held')).toBeVisible();
    await expect(
      attention.getByText(/Also checked, nothing to report/),
    ).toContainText('periods not closed');

    const invoices = page.getByTestId('dashboard-invoices-to-handle');
    await expect(invoices.getByRole('listitem')).toHaveCount(2);
    await expect(invoices.getByRole('listitem').first()).toContainText(
      'Ninja Osaka',
    );
    await expect(page.getByTestId('dashboard-billing')).toContainText(
      '€1,078.00 invoiced',
    );
    await expect(
      page.getByTestId('dashboard-trials').getByRole('listitem'),
    ).toHaveText(/Demo Restaurant.*in 9 days/);

    // Nothing here is counted over a period.
    await expect(page.getByRole('button', { name: '30 days' })).toHaveCount(0);
  });

  test('a line opens the invoices it counts', async ({ page }) => {
    await installShop(page);
    await page.goto('/dashboard?view=billing');
    await page
      .getByTestId('dashboard-attention')
      .getByRole('listitem')
      .filter({ hasText: '1 invoice is overdue' })
      .getByRole('link')
      .click();

    await expect(page).toHaveURL(/\/invoices\?view=overdue$/);
  });

  test('says first that the connection to the payment provider was lost, and leads to its connector', async ({
    page,
  }) => {
    await installDashboardAppMocks(page, createDashboardReadModel());
    await installBillingAppMocks(page, createDashboardBillingModel('appLost'));
    await installConnectorAppMocks(page, new ConnectorAppModel());
    await page.goto('/dashboard?view=billing');

    const first = page
      .getByTestId('dashboard-attention')
      .getByRole('listitem')
      .first();
    await expect(first).toContainText('The connection to Stripe was lost');
    await expect(first).toContainText(
      'Nothing reaches Stripe until it is connected again, and invoices wait meanwhile',
    );
    await expect(tab(page, /^Billing 4$/)).toBeVisible();
    await first.getByRole('link', { name: 'Connector' }).click();

    await expect(page).toHaveURL(/\/integrations\/connectors\/stripe$/);
  });

  test('the count of a tab is the total of its card, what customers owe included', async ({
    page,
  }) => {
    await installShop(page);
    await page.goto('/dashboard?view=billing');

    await expect(tab(page, /^Billing 3$/)).toBeVisible();
    await expectCountOfTabIsTheCards(page, /^Customers \d/);
    const attention = page.getByTestId('dashboard-attention');
    await expect(attention.getByText('1 invoice is overdue')).toBeVisible();
    // Kaiten's own trouble with an invoice is on Billing alone.
    await expect(attention.getByText('1 invoice is held')).toHaveCount(0);
    await expectCountOfTabIsTheCards(page, /^Integration \d/);
    await expectCountOfTabIsTheCards(page, /^Billing \d/);
  });

  test('where billing is off there is no tab, and a link to it opens Customers', async ({
    page,
  }) => {
    await installDashboardAppMocks(page, createDashboardReadModel());
    await page.goto('/dashboard?view=billing&range=7d');

    await expect(page).toHaveURL(/\/dashboard\?range=7d$/);
    await expect(page.getByTestId('dashboard-fleet')).toBeVisible();
    await expect(tab(page, /^Billing/)).toHaveCount(0);
  });

  test('a session that may not read billing has no tab either', async ({
    page,
  }) => {
    await signInWithScopes(page, SESSION_SCOPES.instances);
    await installShop(page);
    await page.goto('/dashboard?view=billing');

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByTestId('dashboard-fleet')).toBeVisible();
    await expect(tab(page, /^Billing/)).toHaveCount(0);
  });

  test('health that cannot be read says so, and never that all is clear', async ({
    page,
  }) => {
    const billing = createDashboardBillingModel();
    billing.providers.armProblem('getBillingHealth', {
      detail: 'the health of billing could not be read',
      status: 500,
    });
    await installDashboardAppMocks(page, createDashboardReadModel());
    await installBillingAppMocks(page, billing);
    await page.goto('/dashboard?view=billing');

    const attention = page.getByTestId('dashboard-attention');
    await expect(attention.getByRole('alert')).toBeVisible();
    await expect(
      attention.getByText('Nothing needs your attention'),
    ).toHaveCount(0);
    // The rest of the tab does not wait for it.
    await expect(page.getByTestId('dashboard-trials')).toContainText(
      'Demo Restaurant',
    );

    await attention.getByRole('button').click();
    await expect(attention.getByText('1 invoice is overdue')).toBeVisible();
  });

  test('on a phone in French the tab is within reach and the page does not slide', async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width: 375 });
    await startInLanguage(page, 'fr');
    await installShop(page);
    // The last of four tabs, off the screen until it is brought into sight; its count
    // comes after it and makes it wider.
    await page.goto('/dashboard?view=billing');
    await expect(tab(page, /^Facturation 3$/)).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByTestId('dashboard-attention').getByText('À traiter'),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(375);
  });
});
