import { expect, test } from '../_support/app-test';
import { FeatureFlagDetailDriver } from '../_support/drivers/feature-flag-detail.driver';
import { FeatureFlagFormDriver } from '../_support/drivers/feature-flag-form.driver';
import { FeatureFlagsListDriver } from '../_support/drivers/feature-flags-list.driver';
import { installFeatureFlagAppMocks } from '../_support/mocks/install-feature-flag-app-mocks';
import { createEditableFeatureFlagModel } from './feature-flags.scenarios';

test('renames a feature flag in place, then adds a targeting rule in configure mode', async ({
  page,
}) => {
  const model = createEditableFeatureFlagModel();
  const detail = new FeatureFlagDetailDriver(page);
  const form = new FeatureFlagFormDriver(page);

  await installFeatureFlagAppMocks(page, model);
  await detail.goto('checkout-experiment');
  await detail.expectLoaded('Checkout Experiment');

  // The name and the description are edited in place on the Overview tab; the
  // slug, which products evaluate the flag by, does not change.
  await detail.editTextInPlace('Edit name', 'Checkout Experiment Pro');
  await detail.expectLoaded('Checkout Experiment Pro');
  await detail.editTextInPlace(
    'Edit description',
    'Controls the premium checkout experiment experience',
  );
  await expect(
    page
      .locator('main')
      .getByText('Controls the premium checkout experiment experience')
      .first(),
  ).toBeVisible();

  await detail.openConfigure();
  await expect(page).toHaveURL(
    /\/feature-flags\/checkout-experiment\?mode=configure$/,
  );
  await expect(form.updateButton()).toBeDisabled();

  await form.openCreateTargetingDialog();
  await form.fillBasicTargeting({
    name: 'Enterprise Cohort',
    rule: 'context.plan == "enterprise"',
    variant: 'express',
  });
  await form.saveTargetingDialog();
  await form.updateButton().click();

  await expect(page).toHaveURL('/feature-flags/checkout-experiment');
  await detail.expectLoaded('Checkout Experiment Pro');

  await detail.openTab('Targeting');
  await detail.expectTargetingRuleVisible('Enterprise Cohort');

  // Cache invalidation: list view must surface the renamed flag and drop the
  // old name. Re-opening the detail must keep the targeting rule visible.
  const list = new FeatureFlagsListDriver(page);
  await list.goto();
  await list.expectFlagVisibleInTable('Checkout Experiment Pro');
  await list.expectFlagHiddenInTable('Checkout Experiment');
  await list.openFlag('Checkout Experiment Pro');
  await detail.expectLoaded('Checkout Experiment Pro');
  await detail.openTab('Targeting');
  await detail.expectTargetingRuleVisible('Enterprise Cohort');
});
