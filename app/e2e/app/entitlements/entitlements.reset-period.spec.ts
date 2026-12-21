import type { Page } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { EntitlementDetailDriver } from '../_support/drivers/entitlement-detail.driver';
import { EntitlementFormDriver } from '../_support/drivers/entitlement-form.driver';
import { EntitlementsListDriver } from '../_support/drivers/entitlements-list.driver';
import { installEntitlementAppMocks } from '../_support/mocks/install-entitlement-app-mocks';
import {
  createEmptyEntitlementsModel,
  createPeriodicEntitlementModel,
  createThresholdEntitlementModel,
} from './entitlements.scenarios';

test('creates an entitlement whose usage resets every month', async ({
  page,
}) => {
  const model = createEmptyEntitlementsModel();
  const list = new EntitlementsListDriver(page);
  const form = new EntitlementFormDriver(page);
  const detail = new EntitlementDetailDriver(page);

  await installEntitlementAppMocks(page, model);
  await list.goto();
  await list.openCreatePage();
  await form.expectLoaded('create');

  await form.fill({ name: 'API Calls' });
  await form.clickNext();
  await form.selectResetPeriod('Every month');
  await form.selectResetAnchor('License start date');
  await form.submitButton().click();
  await expect(page).toHaveURL('/catalog/entitlements/api-calls');

  // Round-trip: the page shows the stored cadence as plain text: the one-way door has shut.
  await expect(detail.generalCard()).toContainText('Every month');
  await expect(detail.generalCard()).toContainText('License start date');
  await expect(detail.fieldEditor('Edit usage reset')).toHaveCount(0);
});

const API_CALLS_WRITES = /^\/api\/entitlements\/api-calls$/;

// The regression entitlementToUpdateBody exists to prevent: a full-replace PUT that
// drops the pair reads as an attempted removal. The app model rejects that, so this
// fails loudly if an edit in place stops echoing the stored window back.
test('keeps the stored window when a periodic entitlement is edited in place', async ({
  page,
}) => {
  const model = createPeriodicEntitlementModel();
  const detail = new EntitlementDetailDriver(page);
  const writes = recordWrites(page, API_CALLS_WRITES);

  await installEntitlementAppMocks(page, model);
  await detail.goto('api-calls');
  await detail.expectLoaded('API Calls');

  await detail.editField('Edit name', 'API Calls Renamed');

  await expectToast(page, 'Change saved: Name');
  await detail.expectLoaded('API Calls Renamed');
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toMatchObject({
    name: 'API Calls Renamed',
    resetAnchor: 'CALENDAR',
    resetPeriod: 'MONTH',
  });
  await expect(detail.generalCard()).toContainText('Every month');
  await expect(detail.generalCard()).toContainText('Calendar');
});

test.describe('the billing date as the alignment of a window', () => {
  const hint = (page: Page) =>
    page.getByTestId('reset-anchor-billing-period-hint');
  const backToCalendar = (page: Page) =>
    page.getByTestId('reset-anchor-back-to-calendar');

  test('is chosen on a monthly cadence, said before it is sent, and fixed once set', async ({
    page,
  }) => {
    const model = createEmptyEntitlementsModel();
    const list = new EntitlementsListDriver(page);
    const form = new EntitlementFormDriver(page);
    const detail = new EntitlementDetailDriver(page);
    const writes = recordWrites(page, API_CALLS_WRITES);

    await installEntitlementAppMocks(page, model);
    await list.goto();
    await list.openCreatePage();
    await form.expectLoaded('create');

    await form.fill({ name: 'API Calls' });
    await form.clickNext();
    await form.selectResetPeriod('Every month');
    await expect(hint(page)).toHaveCount(0);
    await form.selectResetAnchor('Billing date');
    await expect(hint(page)).toContainText(
      'follow the billing date of an instance with a live subscription',
    );
    await form.submitButton().click();
    await expect(page).toHaveURL('/catalog/entitlements/api-calls');

    // The pair came back as sent, and the door has shut on both members.
    await expect(detail.generalCard()).toContainText('Every month');
    await expect(detail.generalCard()).toContainText('Billing date');
    await expect(detail.fieldEditor('Edit usage reset')).toHaveCount(0);

    // Editing something else sends the stored pair back untouched: the model refuses
    // an edit that changes or drops it.
    await detail.editField('Edit name', 'API Calls Renamed');
    await expectToast(page, 'Change saved: Name');
    await detail.expectLoaded('API Calls Renamed');
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].body).toMatchObject({
      name: 'API Calls Renamed',
      resetAnchor: 'BILLING_PERIOD',
      resetPeriod: 'MONTH',
    });
    await expect(detail.generalCard()).toContainText('Billing date');
  });

  test('is listed on a short cadence with the reason it cannot be chosen', async ({
    page,
  }) => {
    const model = createEmptyEntitlementsModel();
    const list = new EntitlementsListDriver(page);
    const form = new EntitlementFormDriver(page);

    await installEntitlementAppMocks(page, model);
    await list.goto();
    await list.openCreatePage();
    await form.fill({ name: 'API Calls' });
    await form.clickNext();
    await form.selectResetPeriod('Every day');
    await form.resetAnchorTrigger().click();

    const unavailable = page.getByRole('option', {
      name: 'Billing date (monthly or yearly only)',
      exact: true,
    });
    await expect(unavailable).toHaveAttribute('aria-disabled', 'true');
    await expect(
      page.getByRole('option', { name: 'Billing date', exact: true }),
    ).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-field-name="resetAnchor"]')).toContainText(
      'They need a monthly or yearly cadence',
    );
  });

  test('falls back to the calendar when the cadence moves to one it cannot follow', async ({
    page,
  }) => {
    const model = createEmptyEntitlementsModel();
    const list = new EntitlementsListDriver(page);
    const form = new EntitlementFormDriver(page);

    await installEntitlementAppMocks(page, model);
    await list.goto();
    await list.openCreatePage();
    await form.fill({ name: 'API Calls' });
    await form.clickNext();
    await form.selectResetPeriod('Every year');
    await form.selectResetAnchor('Billing date');
    await expect(form.resetAnchorTrigger()).toContainText('Billing date');

    await expect(backToCalendar(page)).toHaveCount(0);

    await form.selectResetPeriod('Every week');
    await expect(form.resetAnchorTrigger()).toContainText('Calendar');
    await expect(hint(page)).toHaveCount(0);
    // The person is told their choice was changed, until they choose again.
    await expect(backToCalendar(page)).toContainText(
      'The alignment was set back to Calendar',
    );
    await form.selectResetAnchor('License start date');
    await expect(backToCalendar(page)).toHaveCount(0);
  });

  test('is adopted once by a lifetime counter, in place, with the anchor chosen then', async ({
    page,
  }) => {
    const model = createThresholdEntitlementModel();
    const detail = new EntitlementDetailDriver(page);
    const writes = recordWrites(page, API_CALLS_WRITES);

    await installEntitlementAppMocks(page, model);
    await detail.goto('api-calls');
    await detail.expectLoaded('API Calls');
    await expect(detail.fieldEditor('Edit usage reset')).toHaveText(
      'Never (lifetime)',
    );

    const editor = detail.fieldEditorPopover('Edit usage reset');
    await detail.fieldEditor('Edit usage reset').click();
    await expect(editor).toBeVisible();
    // The alignment is asked once a cadence is chosen; the billing date needs a month or a year.
    await expect(
      editor.getByRole('group', { name: 'Window aligned on', exact: true }),
    ).toHaveCount(0);
    await detail.resetChoice('Usage resets', 'Every week').click();
    await expect(
      detail.resetChoice(
        'Window aligned on',
        'Billing date (monthly or yearly only)',
      ),
    ).toBeDisabled();
    await detail.resetChoice('Usage resets', 'Every year').click();
    await detail.resetChoice('Window aligned on', 'Billing date').click();
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(editor).toBeHidden();

    await expectToast(page, 'Change saved: Usage resets');
    await expect(detail.generalCard()).toContainText('Every year');
    await expect(detail.generalCard()).toContainText('Billing date');
    // Set once and for good: the cadence is plain text now.
    await expect(detail.fieldEditor('Edit usage reset')).toHaveCount(0);
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0].body).toMatchObject({
      resetAnchor: 'BILLING_PERIOD',
      resetPeriod: 'YEAR',
      warningThresholdPercent: 80,
    });
  });

  test('shows the refusal of the API on the anchor in the words of the console, and lets it be sent again once the anchor changes', async ({
    page,
  }) => {
    const model = createEmptyEntitlementsModel();
    const list = new EntitlementsListDriver(page);
    const form = new EntitlementFormDriver(page);
    const detail = 'resetAnchor BILLING_PERIOD takes resetPeriod MONTH or YEAR';
    const sentence =
      'The billing date needs a monthly or yearly cadence. Choose another alignment or another cadence.';
    model.setNextProblem('create', {
      code: 'CreateEntitlement.InvalidResetAnchor',
      detail,
      status: 422,
    });

    await installEntitlementAppMocks(page, model);
    await list.goto();
    await list.openCreatePage();
    await form.fill({ name: 'API Calls' });
    await form.clickNext();
    await form.selectResetPeriod('Every month');
    await form.selectResetAnchor('Billing date');
    await form.submitButton().click();

    await expect(page.locator('[data-field-name="resetAnchor"]')).toContainText(
      sentence,
    );
    await expect(
      page.locator('[data-field-name="resetAnchor"]'),
    ).not.toContainText(detail);
    await expect(page).toHaveURL(/\/catalog\/entitlements\/new/);

    await form.selectResetAnchor('Calendar');
    await expect(
      page.locator('[data-field-name="resetAnchor"]'),
    ).not.toContainText(sentence);
    await form.submitButton().click();
    await expect(page).toHaveURL('/catalog/entitlements/api-calls');
  });
});
