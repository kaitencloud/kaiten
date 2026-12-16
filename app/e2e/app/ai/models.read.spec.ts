import { expect, test } from '../_support/app-test';
import { AiModelsDriver } from '../_support/drivers/ai-models.driver';
import { FilterToolbarDriver } from '../_support/drivers/filter-toolbar.driver';
import { installAiWorldMocks } from '../_support/mocks/install-ai-app-mocks';
import { createAiWorldModels } from './ai.scenarios';

// The list of models: its vendor cost, the count of active rules that name a
// model, which links to the rate card on it, and the status filter.

test.describe('the model list', () => {
  test.beforeEach(async ({ page }) => {
    await installAiWorldMocks(page, createAiWorldModels());
  });

  test('shows the vendor cost and the rules that name a model', async ({
    page,
  }) => {
    const models = new AiModelsDriver(page);
    await models.goto();

    await expect(models.row('Claude Sonnet 4.5')).toContainText(
      '$3 in · $15 out / 1M tokens',
    );
    await expect(models.rulesLink('Claude Sonnet 4.5')).toHaveAccessibleName(
      'Open the rate card on Claude Sonnet 4.5: 6 rules name it',
    );
    await expect(models.rulesLink('Claude Haiku 4.5')).toContainText('No rule');
  });

  test('hides the archived models, and opens the rate card on a model’s rules', async ({
    page,
  }) => {
    const models = new AiModelsDriver(page);
    await models.goto();

    await models.search('whisper');
    await expect(models.row('Whisper large v3')).toBeVisible();
    await models.chooseStatus('Hide archived');
    await expect(models.row('Whisper large v3')).toHaveCount(0);
    await models.search('');

    await models.chooseStatus('All statuses');
    await models.rulesLink('Claude Sonnet 4.5').click();
    await expect(page).toHaveURL(/\/ai\/pricing\?q=claude-sonnet-4-5/);
    await expect(page.getByRole('table', { name: /^Rate card/ })).toBeVisible();
  });

  test('filters by vendor, and keeps the way back to an entitlement as wide as its words', async ({
    page,
  }) => {
    const models = new AiModelsDriver(page);
    const toolbar = new FilterToolbarDriver(page);
    await page.goto('/ai/models?entitlementSlug=ai-credits');

    await toolbar.addFilter('Vendor');
    await toolbar.pick('Google');
    await expect(models.row('Gemini 2.5 Pro')).toBeVisible();
    await expect(models.row('Claude Sonnet 4.5')).toHaveCount(0);

    const back = page.getByRole('button', { name: 'Back to entitlement' });
    const width = await back.evaluate((node) => ({
      button: node.getBoundingClientRect().width,
      parent: node.parentElement?.getBoundingClientRect().width ?? 0,
    }));
    expect(width.button).toBeLessThan(width.parent / 2);
    // On the gutter of the page, as the table (inside a 1 px border) is.
    const [button, table] = await Promise.all([
      back.boundingBox(),
      page.getByRole('table').boundingBox(),
    ]);
    expect(Math.abs((button?.x ?? 0) - (table?.x ?? 0))).toBeLessThanOrEqual(1);
  });
});
