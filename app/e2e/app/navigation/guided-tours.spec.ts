import type { Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import { CustomerFormDriver } from '../_support/drivers/customer-form.driver';
import { CustomersListDriver } from '../_support/drivers/customers-list.driver';
import { FeatureFlagsListDriver } from '../_support/drivers/feature-flags-list.driver';
import { startWithWorkAreas } from '../_support/language';
import { installFlagEvaluations } from '../_support/mocks/install-app-mocks';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installCustomerAppMocks } from '../_support/mocks/install-customer-app-mocks';
import { installFeatureFlagAppMocks } from '../_support/mocks/install-feature-flag-app-mocks';
import { BillingAppModel } from '../_support/model/billing-app-model';
import { billingCapabilitiesProfiles } from '../_support/model/billing-capabilities';
import { createEmptyCustomersModel } from '../customers/customers.scenarios';
import { createEmptyFeatureFlagsModel } from '../feature-flags/feature-flags.scenarios';

const step = (page: Page, title: string) =>
  page.getByRole('dialog', { name: title, exact: true });

test.describe('the question about what the person comes to do', () => {
  const question = (page: Page) =>
    page.getByRole('dialog', { name: 'What brings you to Kaiten?' });
  const area = (page: Page, label: string) =>
    question(page).getByRole('button', { name: new RegExp(`^${label}`) });

  test.beforeEach(async ({ page }) => {
    await installCustomerAppMocks(page, createEmptyCustomersModel());
  });

  test('takes an answer, or takes it back, and starts its tour', async ({
    page,
  }) => {
    await installFlagEvaluations(page, { onboarding: true });
    await page.goto('/customers');

    await expect(question(page)).toBeVisible();
    const start = page.getByRole('button', { name: 'Start the tour' });
    await expect(start).toBeDisabled();

    await area(page, 'Look after customers').click();
    await area(page, 'Build the offer').click();
    await expect(area(page, 'Look after customers')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Ticked by mistake: a second click takes it back.
    await area(page, 'Build the offer').click();
    await start.click();

    await expect(question(page)).toBeHidden();
    await expect(step(page, 'Welcome to Kaiten')).toBeVisible();
    // The dialog gave the focus back before the tour took it.
    await expect(
      step(page, 'Welcome to Kaiten').getByRole('button', { name: 'Next' }),
    ).toBeFocused();

    await page.reload();
    await expect(
      page.getByRole('button', { name: 'Guided tours' }),
    ).toBeVisible();
    await expect(question(page)).toBeHidden();
  });

  test('may be passed, is not asked again, and waits in the menu', async ({
    page,
  }) => {
    await installFlagEvaluations(page, { onboarding: true });
    await page.goto('/customers');
    await expect(question(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(question(page)).toBeHidden();
    await expect(page.locator('.driver-popover')).toHaveCount(0);

    await page.reload();
    await page.getByRole('button', { name: 'Guided tours' }).click();
    await page.getByRole('menuitem', { name: 'Change my answer' }).click();
    await area(page, 'Connect our product').click();
    await page.getByRole('button', { name: 'Explore on my own' }).click();
    await expect(question(page)).toBeHidden();
    await expect(page.locator('.driver-popover')).toHaveCount(0);

    await page.getByRole('button', { name: 'Guided tours' }).click();
    await page.getByRole('menuitem', { name: 'Change my answer' }).click();
    await expect(area(page, 'Connect our product')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('offers billing only where it is on, beside the other answers', async ({
    page,
  }) => {
    await installFlagEvaluations(page, { onboarding: true });
    await page.goto('/customers');
    await expect(area(page, 'Connect our product')).toBeVisible();
    await expect(area(page, 'Manage billing')).toHaveCount(0);

    await installBillingAppMocks(
      page,
      new BillingAppModel({
        capabilities: billingCapabilitiesProfiles.stack(),
      }),
    );
    await page.reload();
    await area(page, 'Manage billing').click();
    // Billing has no tour: nothing to start, until another area is ticked.
    await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Start the tour' }),
    ).toHaveCount(0);

    await area(page, 'Look after customers').click();
    await page.getByRole('button', { name: 'Start the tour' }).click();
    await expect(step(page, 'Welcome to Kaiten')).toBeVisible();
  });

  test('is not asked where the onboarding is off', async ({ page }) => {
    await page.goto('/customers');

    await expect(
      page.getByRole('link', { name: 'New Customer' }),
    ).toBeVisible();
    await expect(question(page)).toBeHidden();
    await expect(
      page.getByRole('button', { name: 'Guided tours' }),
    ).toHaveCount(0);
  });
});

test.describe('the tour that creates a customer', () => {
  test.beforeEach(async ({ page }) => {
    await installCustomerAppMocks(page, createEmptyCustomersModel());
    await installFlagEvaluations(page, { onboarding: true });
    await startWithWorkAreas(page);
    await new CustomersListDriver(page).goto();
    await page.getByRole('button', { name: 'Guided tours' }).click();
    await page
      .getByRole('menuitem', { name: 'Create your first customer' })
      .click();
    await expect(step(page, 'Welcome to Kaiten')).toBeVisible();
  });

  test('follows the clicks of the person through the pages and into the dialog', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'Next' }).click();

    await expect(step(page, 'Your customers')).toBeVisible();
    await page
      .getByRole('link', { name: 'Customers', exact: true })
      .first()
      .click();

    await expect(step(page, 'Add a customer')).toBeVisible();
    await page.getByRole('link', { name: 'New Customer' }).click();

    // The step stands over a modal dialog of the console, whose field stays usable.
    await expect(step(page, 'Name it')).toBeVisible();
    const name = new CustomerFormDriver(page).nameField();
    await name.fill('Orbit Labs');
    await expect(name).toHaveValue('Orbit Labs');
    await expect(page).toHaveURL('/customers/new');

    await step(page, 'Name it')
      .getByRole('button', { name: 'Previous' })
      .click();
    await expect(page).toHaveURL('/customers');
    await expect(step(page, 'Add a customer')).toBeVisible();
    await page.getByRole('link', { name: 'New Customer' }).click();
    await step(page, 'Name it').getByRole('button', { name: 'Next' }).click();

    await expect(page).toHaveURL('/customers');
    await page.getByRole('button', { name: 'Finish' }).click();
    await expect(step(page, 'That is it')).toBeHidden();
  });

  test('ends on Escape and leaves the page usable', async ({ page }) => {
    await page.keyboard.press('Escape');

    await expect(step(page, 'Welcome to Kaiten')).toBeHidden();
    await page.getByRole('link', { name: 'New Customer' }).click();
    await expect(page).toHaveURL('/customers/new');
  });
});

test('the tour of the feature flags goes to its end and leaves the form open', async ({
  page,
}) => {
  await installFeatureFlagAppMocks(page, createEmptyFeatureFlagsModel());
  await installFlagEvaluations(page, { onboarding: true });
  await startWithWorkAreas(page);
  await new FeatureFlagsListDriver(page).goto();
  await page.getByRole('button', { name: 'Guided tours' }).click();
  await page.getByRole('menuitem', { name: 'Discover feature flags' }).click();

  await step(page, 'Release without deploying')
    .getByRole('button', { name: 'Next' })
    .click();
  await expect(step(page, 'Your feature flags')).toBeVisible();
  await page
    .getByRole('link', { name: 'Feature Flags', exact: true })
    .first()
    .click();
  await expect(step(page, 'Create a flag')).toBeVisible();
  await page.locator('a[href="/feature-flags/new"]').click();

  await step(page, 'One step at a time')
    .getByRole('button', { name: 'Next' })
    .click();
  await step(page, 'Your turn').getByRole('button', { name: 'Finish' }).click();

  await expect(step(page, 'Your turn')).toBeHidden();
  await expect(page).toHaveURL('/feature-flags/new');
  await expect(
    page.getByRole('heading', { name: 'New Feature Flag' }),
  ).toBeVisible();
});
