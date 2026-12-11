import { expect, test } from '../_support/app-test';
import { expectNoAccessibilityViolations } from '../_support/assertions/accessibility';
import { InstanceEntitlementsDriver } from '../_support/drivers/instance-entitlements.driver';
import { startInLanguage } from '../_support/language';
import {
  installAiCapability,
  installFlagEvaluations,
} from '../_support/mocks/install-app-mocks';
import { installEntitlementAppMocks } from '../_support/mocks/install-entitlement-app-mocks';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import {
  createUsageGaugeModels,
  USAGE_GAUGE_NOW,
} from '../_support/model/instance-usage-gauge';

test.describe('an entitlement usage gauge', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(USAGE_GAUGE_NOW);
    const models = createUsageGaugeModels();
    await installAiCapability(page, true);
    await installFlagEvaluations(page, { 'ai-credits': true });
    await installInstanceAppMocks(page, models.instances);
    await installEntitlementAppMocks(page, models.entitlements);
  });
  test('marks the warning and dates the limit at the current window pace', async ({
    page,
  }) => {
    const tab = new InstanceEntitlementsDriver(page);
    await tab.goto('acme-prod');
    await expect(
      tab.row('Calls').locator('[data-segment="warning"]'),
    ).toHaveCSS('border-left-style', 'dashed');
    await expect(tab.row('Calls').getByTestId('usage-outlook')).toHaveText(
      'Limit on Nov 17',
    );
    await expect(tab.usageCard()).toContainText('Warning threshold 80 %');
    await expect(tab.usageCard()).toContainText(
      'At the present pace, the limit will be reached on November 17, 13 days before the reset',
    );
    await expectNoAccessibilityViolations(page);
  });
  test('aims at the ceiling of a counter in its tolerated overage', async ({
    page,
  }) => {
    const tab = new InstanceEntitlementsDriver(page);
    await tab.goto('acme-prod');
    await expect(tab.row('Exports').getByTestId('usage-outlook')).toHaveText(
      'Ceiling on Nov 11',
    );
    await expect(tab.usageCard()).toContainText(
      'At the present pace, the tolerated ceiling will be reached on November 11',
    );
  });
  test('does not date a sum, a highest-resource figure or a lifetime counter', async ({
    page,
  }) => {
    const tab = new InstanceEntitlementsDriver(page);
    await tab.goto('acme-prod');
    for (const [name, used] of [
      ['Combined total', '1,650'],
      ['Sources per resource', '600'],
      ['AI credits', '600'],
    ]) {
      await expect(tab.row(name)).toBeVisible();
      await expect(tab.row(name)).toContainText(used);
      const cardRow = tab
        .usageCard()
        .locator('.space-y-2')
        .filter({ has: page.getByText(name, { exact: true }) });
      await expect(cardRow).toHaveCount(1);
      await expect(cardRow).toContainText(used);
      await expect(cardRow.getByTestId('usage-outlook')).toHaveCount(0);
      await expect(cardRow.locator('[data-segment="warning"]')).toHaveCount(0);
      await expect(cardRow).not.toContainText('Warning threshold');
      await expect(tab.row(name).getByTestId('usage-outlook')).toHaveCount(0);
      await expect(
        tab.row(name).locator('[data-segment="warning"]'),
      ).toHaveCount(0);
    }
    await expect(tab.row('Sources per resource')).toContainText('1 resource');
    await expect(tab.row('Seats').getByTestId('usage-outlook')).toHaveCount(0);
    await expect(tab.usageCard()).toContainText(
      'No projection: this counter has no window and never resets.',
    );
  });
  test('uses French warning, outlook and UTC date', async ({ page }) => {
    const tab = new InstanceEntitlementsDriver(page);
    await startInLanguage(page, 'fr');
    await tab.goto('acme-prod');
    await expect(tab.row('Calls').getByTestId('usage-outlook')).toHaveText(
      'Limite le 17 nov.',
    );
    await expect(tab.usageCard()).toContainText('Seuil d’avertissement 80 %');
    await expect(tab.usageCard()).toContainText(
      'Au rythme actuel, la limite sera atteinte le 17 novembre, 13 jours avant la remise à zéro',
    );
  });
});
