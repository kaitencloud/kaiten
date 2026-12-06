import type { Page } from '@playwright/test';
import { expect, recordWrites, test } from '../_support/app-test';
import { FeatureFlagDetailDriver } from '../_support/drivers/feature-flag-detail.driver';
import { FeatureFlagFormDriver } from '../_support/drivers/feature-flag-form.driver';
import { FeatureFlagsListDriver } from '../_support/drivers/feature-flags-list.driver';
import { installFeatureFlagAppMocks } from '../_support/mocks/install-feature-flag-app-mocks';
import { createTargetingRulesFeatureFlagModel } from './feature-flags.scenarios';

const ALPHA = { name: 'Alpha cohort', rule: 'context.cohort == "alpha"' };
const BETA = { name: 'Beta cohort', rule: 'context.cohort == "beta"' };
const GAMMA = { name: 'Gamma cohort', rule: 'context.cohort == "gamma"' };

const alpha = { ...ALPHA, type: 'basic', variant: 'express' };
const beta = { ...BETA, type: 'basic', variant: 'classic' };
const gamma = { ...GAMMA, type: 'basic', variant: 'express' };

/**
 * Opens the flag in configure mode, with the page recording what the update
 * sends. The three tests start from the same flag: three rules, in the order
 * Alpha, Beta, Gamma.
 */
async function openFlagToConfigure(page: Page) {
  const detail = new FeatureFlagDetailDriver(page);
  const form = new FeatureFlagFormDriver(page);
  const updates = recordWrites(page, /^\/api\/feature-flags\/release-gate$/, [
    'PUT',
  ]);

  await installFeatureFlagAppMocks(
    page,
    createTargetingRulesFeatureFlagModel(),
  );
  await detail.goto('release-gate');
  await detail.expectLoaded('Release Gate');
  await detail.openTab('Targeting');
  await detail.expectTargetingRulesInOrder([ALPHA.name, BETA.name, GAMMA.name]);
  await detail.openConfigure();
  await form.expectTargetingRulesInOrder([ALPHA.name, BETA.name, GAMMA.name]);

  return { detail, form, updates };
}

/** Saves the flag and comes back to what the detail page shows of its rules. */
async function saveAndOpenTargeting(
  page: Page,
  form: FeatureFlagFormDriver,
  detail: FeatureFlagDetailDriver,
) {
  await form.updateButton().click();
  await expect(page).toHaveURL('/feature-flags/release-gate');
  await detail.expectLoaded('Release Gate');
  await detail.openTab('Targeting');
}

/**
 * Loads the list again and opens the flag from it: the page then reads what the
 * API holds, where the detail right after the save showed what the app cached.
 */
async function reopenFromTheList(page: Page, detail: FeatureFlagDetailDriver) {
  const list = new FeatureFlagsListDriver(page);

  await list.goto();
  await list.openFlag('Release Gate');
  await detail.expectLoaded('Release Gate');
  await detail.openTab('Targeting');
}

test.describe('feature-flags targeting rules', () => {
  test('edits a rule: the update carries it, and the detail and the list show it', async ({
    page,
  }) => {
    const { detail, form, updates } = await openFlagToConfigure(page);

    await form.editTargetingRule(BETA.name, {
      name: 'Beta cohort (EU)',
      variant: 'express',
    });
    // The rule stays where it was: only what was edited changes.
    await form.expectTargetingRulesInOrder([
      ALPHA.name,
      'Beta cohort (EU)',
      GAMMA.name,
    ]);
    await saveAndOpenTargeting(page, form, detail);

    expect(updates).toHaveLength(1);
    expect(updates[0].body).toMatchObject({
      targetings: [
        alpha,
        { ...beta, name: 'Beta cohort (EU)', variant: 'express' },
        gamma,
      ],
    });
    await detail.expectTargetingRulesInOrder([
      ALPHA.name,
      'Beta cohort (EU)',
      GAMMA.name,
    ]);
    await detail.expectTargetingRuleAbsent(BETA.name);

    await reopenFromTheList(page, detail);
    await detail.expectTargetingRulesInOrder([
      ALPHA.name,
      'Beta cohort (EU)',
      GAMMA.name,
    ]);
    await detail.expectTargetingRuleAbsent(BETA.name);
  });

  test('deletes a rule only once it is confirmed, and the detail and the list drop it', async ({
    page,
  }) => {
    const { detail, form, updates } = await openFlagToConfigure(page);

    await form.deleteTargetingRule(ALPHA.name, 'cancel');
    await form.expectTargetingRulesInOrder([ALPHA.name, BETA.name, GAMMA.name]);

    await form.deleteTargetingRule(ALPHA.name, 'confirm');
    await form.expectTargetingRuleAbsent(ALPHA.name);
    await form.expectTargetingRulesInOrder([BETA.name, GAMMA.name]);
    // Nothing has been sent: the flag is saved by its own button.
    expect(updates).toHaveLength(0);
    await saveAndOpenTargeting(page, form, detail);

    expect(updates).toHaveLength(1);
    expect(updates[0].body).toMatchObject({ targetings: [beta, gamma] });
    await detail.expectTargetingRulesInOrder([BETA.name, GAMMA.name]);
    await detail.expectTargetingRuleAbsent(ALPHA.name);

    await reopenFromTheList(page, detail);
    await detail.expectTargetingRulesInOrder([BETA.name, GAMMA.name]);
    await detail.expectTargetingRuleAbsent(ALPHA.name);
  });

  test('reorders the rules with the arrows, and they are saved in that order', async ({
    page,
  }) => {
    const { detail, form, updates } = await openFlagToConfigure(page);

    // The ends have nowhere to go.
    await form.expectCannotMoveTargetingRule(ALPHA.name, 'up');
    await form.expectCannotMoveTargetingRule(GAMMA.name, 'down');

    await form.moveTargetingRule(GAMMA.name, 'up');
    await form.expectTargetingRulesInOrder([ALPHA.name, GAMMA.name, BETA.name]);
    await form.moveTargetingRule(ALPHA.name, 'down');
    await form.expectTargetingRulesInOrder([GAMMA.name, ALPHA.name, BETA.name]);
    await saveAndOpenTargeting(page, form, detail);

    expect(updates).toHaveLength(1);
    expect(updates[0].body).toMatchObject({ targetings: [gamma, alpha, beta] });
    await detail.expectTargetingRulesInOrder([
      GAMMA.name,
      ALPHA.name,
      BETA.name,
    ]);

    await reopenFromTheList(page, detail);
    await detail.expectTargetingRulesInOrder([
      GAMMA.name,
      ALPHA.name,
      BETA.name,
    ]);
  });
});
