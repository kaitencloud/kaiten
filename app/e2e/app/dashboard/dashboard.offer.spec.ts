import type { Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import { startInLanguage } from '../_support/language';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installDashboardAppMocks } from '../_support/mocks/install-dashboard-app-mocks';
import { installFeatureFlagAppMocks } from '../_support/mocks/install-feature-flag-app-mocks';
import { buildDashboardSummary } from '../_support/model/dashboard-summary';
import { DashboardAppModel } from '../_support/model/dashboard-app-model';
import {
  createDashboardBillingModel,
  createDashboardFlagsModel,
  createDashboardReadModel,
} from './dashboard.scenarios';

async function installShop(page: Page) {
  await installDashboardAppMocks(page, createDashboardReadModel());
  await installFeatureFlagAppMocks(page, createDashboardFlagsModel());
}

const tab = (page: Page, name: RegExp) =>
  page.getByRole('main').getByRole('link', { name });

test.describe('dashboard offer', () => {
  test('says what to tidy up, who runs what, the flags to review and the rollouts', async ({
    page,
  }) => {
    await installShop(page);
    await page.goto('/dashboard');
    // One instance on an archived version, one flag nobody evaluates.
    await tab(page, /^Offer 2$/).click();

    await expect(page).toHaveURL(/\/dashboard\?view=offer$/);
    const attention = page.getByTestId('dashboard-attention');
    await expect(attention.getByText('2 items')).toBeVisible();
    await expect(
      attention.getByText('Premium v1 is archived and 1 instance runs it'),
    ).toBeVisible();
    await expect(
      attention.getByText('1 enabled flag was not evaluated over the period'),
    ).toBeVisible();
    await expect(page.getByTestId('dashboard-license-mix')).toContainText(
      'premium',
    );

    const review = page.getByTestId('dashboard-flags-to-review');
    await expect(review.getByRole('listitem')).toHaveText([
      /Random Discount.*Not evaluated/,
      /Discount Campaign.*Rollout complete/,
    ]);
    const rollouts = page.getByTestId('dashboard-rollouts');
    await expect(rollouts.getByRole('listitem')).toHaveText([
      /New Ordering Flow.*50% today/,
      /Promo Banner.*starts in 4 days/,
    ]);
  });

  test('its lines open the flags and the License they are about', async ({
    page,
  }) => {
    await installShop(page);
    await page.goto('/dashboard?view=offer&range=7d');
    const attention = page.getByTestId('dashboard-attention');

    await expect(
      attention.getByRole('link', { name: /^Open the License/ }),
    ).toHaveAttribute('href', '/catalog/licenses/premium');
    await attention.getByRole('link', { name: /^Feature flags/ }).click();
    await expect(page).toHaveURL(/\/feature-flags\?.*signal=never-evaluated/);
  });

  test('a session that may not read flags has the Licenses and no word on flags', async ({
    page,
  }) => {
    const { featureFlags: _unread, ...summary } = buildDashboardSummary();
    await installDashboardAppMocks(page, new DashboardAppModel(summary));
    await page.goto('/dashboard?view=offer');

    await expect(page.getByTestId('dashboard-license-mix')).toBeVisible();
    await expect(page.getByTestId('dashboard-attention')).not.toContainText(
      /flag/i,
    );
    await expect(page.getByTestId('dashboard-flags-to-review')).toHaveCount(0);
    await expect(page.getByTestId('dashboard-rollouts')).toHaveCount(0);
  });

  test('on a phone in French the cards keep to the screen, and the last tab a link opens is in sight', async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width: 375 });
    await startInLanguage(page, 'fr');
    await installShop(page);
    await installBillingAppMocks(page, createDashboardBillingModel());
    await page.goto('/dashboard?view=offer');

    await expect(page.getByTestId('dashboard-rollouts')).toContainText(
      'New Ordering Flow',
    );
    for (const card of await page.locator('main [data-slot="card"]').all()) {
      const box = await card.boundingBox();
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375);
    }

    await page.goto('/dashboard?view=billing');
    // The count comes after the tab, and makes it wider.
    await expect(tab(page, /^Facturation 3$/)).toBeInViewport({ ratio: 1 });
  });
});
