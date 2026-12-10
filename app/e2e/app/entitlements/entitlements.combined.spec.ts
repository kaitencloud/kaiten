import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { expectErrorToast } from '../_support/assertions/toast';
import { EntitlementDetailDriver } from '../_support/drivers/entitlement-detail.driver';
import { EntitlementFormDriver } from '../_support/drivers/entitlement-form.driver';
import { EntitlementsListDriver } from '../_support/drivers/entitlements-list.driver';
import { installEntitlementAppMocks } from '../_support/mocks/install-entitlement-app-mocks';
import {
  createCombinableEntitlementsModel,
  createCombinableWithPerResourceModel,
  createCombinedEntitlementModel,
  createMonthlyCombinedEntitlementModel,
} from './entitlements.scenarios';

// A combined entitlement is the weighted sum of the usage of other entitlements, its
// sources, computed when it is read: the vendor shows its customers one "Credits" line in
// place of the two behind it. It is chosen once, takes the window its sources share, and
// enforces nothing. The sources are picked among what can be summed, each with a weight,
// the rate one unit of it is worth.

test.describe('creating a combined entitlement', () => {
  test('sums two entitlements at their weights, and takes no window of its own', async ({
    page,
  }) => {
    const model = createCombinableEntitlementsModel();
    const list = new EntitlementsListDriver(page);
    const form = new EntitlementFormDriver(page);
    const writes = recordWrites(page, /\/api\/entitlements$/);

    await installEntitlementAppMocks(page, model);
    await list.goto();
    await list.openCreatePage();
    await form.fill({ name: 'Credits' });
    await form.clickNext();

    await form.selectUsageSource('Combined');
    // Two lines start the list, the least a sum can have.
    await expect(form.sourceRows()).toHaveCount(2);
    // A combined entitlement is always a sum: the aggregation is shown, greyed.
    await expect(form.aggregationTrigger()).toBeDisabled();
    await expect(form.aggregationTrigger()).toContainText('Sum');

    await form.chooseSource(1, 'Firecrawl Credits');
    await form.setSourceWeight(1, '0.4');
    await form.chooseSource(2, 'AI Credits');
    await form.setSourceWeight(2, '0.6');
    await expect(form.combinedWindow()).toContainText('Never (lifetime)');
    await form.submitButton().click();

    await expect(page).toHaveURL('/catalog/entitlements/credits');
    expect(writes).toHaveLength(1);
    expect(writes[0].body).toMatchObject({
      aggregationMethod: 'SUM',
      name: 'Credits',
      sources: [
        { entitlementSlug: 'firecrawl-credits', weight: '0.4' },
        { entitlementSlug: 'ai-credits', weight: '0.6' },
      ],
      type: 'NUMBER',
      usageSource: 'COMBINED_USAGE',
    });
    // The window is the sources': the API derives it, and refuses a value that is not theirs.
    expect(writes[0].body).not.toHaveProperty('resetPeriod');
    expect(writes[0].body).not.toHaveProperty('resetAnchor');
    expect(writes[0].body).not.toHaveProperty('warningThresholdPercent');

    // It is stored with its sources, which the API lists alphabetically.
    const stored = await page.evaluate(async () =>
      (await fetch('/api/entitlements/credits')).json(),
    );
    expect(stored).toMatchObject({
      usageSource: 'COMBINED_USAGE',
      sources: [
        { entitlementSlug: 'ai-credits', weight: '0.6' },
        { entitlementSlug: 'firecrawl-credits', weight: '0.4' },
      ],
    });
  });

  test('offers only what can be summed, and only what shares the window of the other lines', async ({
    page,
  }) => {
    const model = createCombinableEntitlementsModel();
    const form = new EntitlementFormDriver(page);

    await installEntitlementAppMocks(page, model);
    await page.goto('/catalog/entitlements/new');
    await form.fill({ name: 'Throughput' });
    await form.clickNext();
    await form.selectUsageSource('Combined');

    // Counters that are summed or counted: not the average, not the flag.
    expect(await form.offeredSources(1)).toEqual([
      'AI Credits',
      'Firecrawl Credits',
      'Monthly Exports',
      'Monthly Requests',
    ]);
    await expect(form.combinedWindow()).toContainText(
      'Choose the sources to see the window',
    );

    await form.chooseSource(1, 'Monthly Requests');
    // The window is the one the sources share, which cannot be chosen.
    await expect(form.combinedWindow()).toContainText('Every month');
    await expect(form.combinedWindow()).toContainText('Calendar');
    expect(await form.offeredSources(2)).toEqual(['Monthly Exports']);
    await form.chooseSource(2, 'Monthly Exports');
    // A source is named once: each line offers what the other does not name, and keeps its own.
    expect(await form.offeredSources(1)).toEqual(['Monthly Requests']);
    expect(await form.offeredSources(2)).toEqual(['Monthly Exports']);
  });

  // A combined entitlement sums counters that apply to the whole instance: one that is kept for each
  // resource of an instance is not one of them, so no line offers it, and the API refuses it.
  test('never offers an entitlement that counts per resource, which a combined one cannot sum', async ({
    page,
  }) => {
    const model = createCombinableWithPerResourceModel();
    const form = new EntitlementFormDriver(page);

    await installEntitlementAppMocks(page, model);
    await page.goto('/catalog/entitlements/new');
    await form.fill({ name: 'Credits' });
    await form.clickNext();
    await form.selectUsageSource('Combined');

    // The catalogue holds it, summed and on the lifetime window of the first two, and it is not offered.
    expect(await form.offeredSources(1)).toEqual([
      'AI Credits',
      'Firecrawl Credits',
      'Monthly Exports',
      'Monthly Requests',
    ]);
    await form.chooseSource(1, 'Firecrawl Credits');
    expect(await form.offeredSources(2)).toEqual(['AI Credits']);
  });

  // One counter for each resource and a combined usage exclude each other, and the form keeps them
  // apart: combined is listed and cannot be chosen while the limit applies to each resource, and
  // choosing it holds the limit at one counter for each instance, locked.
  test('keeps one counter for each resource and a combined usage apart', async ({
    page,
  }) => {
    const model = createCombinableEntitlementsModel();
    const form = new EntitlementFormDriver(page);
    const writes = recordWrites(page, /\/api\/entitlements$/);

    await installEntitlementAppMocks(page, model);
    await page.goto('/catalog/entitlements/new');
    await form.fill({ name: 'Credits' });
    await form.clickNext();

    await form.selectLimitScope('One counter per resource');
    await form.usageSourceTrigger().click();
    const unavailable = page.getByRole('option', {
      name: 'Combined (not with one counter per resource)',
    });
    await expect(unavailable).toHaveAttribute('aria-disabled', 'true');
    await unavailable.click({ force: true });
    await expect(form.usageSourceTrigger()).toContainText('Calculated');
    await expect(form.sourceRows()).toHaveCount(0);

    // Back to the instance, combined is offered; choosing it locks the limit there.
    await page.keyboard.press('Escape');
    await form.selectLimitScope('One counter per instance');
    await form.selectUsageSource('Combined');
    await expect(form.limitScopeTrigger()).toBeDisabled();
    await expect(form.limitScopeTrigger()).toContainText(
      'One counter per instance',
    );
    await expect(
      page
        .locator('[data-field-name="limitScope"]')
        .getByText(
          /A combined entitlement sums counters that apply to the whole instance/,
        ),
    ).toBeVisible();

    await form.chooseSource(1, 'Firecrawl Credits');
    await form.chooseSource(2, 'AI Credits');
    await form.submitButton().click();

    await expect(page).toHaveURL('/catalog/entitlements/credits');
    expect(writes).toHaveLength(1);
    expect(writes[0].body).toMatchObject({
      limitScope: 'INSTANCE',
      usageSource: 'COMBINED_USAGE',
    });
    const stored = await page.evaluate(async () =>
      (await fetch('/api/entitlements/credits')).json(),
    );
    expect(stored.limitScope).toBe('INSTANCE');
  });

  test('is not sent with fewer than two sources or a weight that is not a positive number', async ({
    page,
  }) => {
    const model = createCombinableEntitlementsModel();
    const form = new EntitlementFormDriver(page);
    const writes = recordWrites(page, /\/api\/entitlements$/);

    await installEntitlementAppMocks(page, model);
    await page.goto('/catalog/entitlements/new');
    await form.fill({ name: 'Credits' });
    await form.clickNext();
    await form.selectUsageSource('Combined');
    await form.chooseSource(1, 'Firecrawl Credits');
    await form.chooseSource(2, 'AI Credits');
    await expect(form.submitButton()).toBeEnabled();

    await form.setSourceWeight(2, '0');
    await expect(
      form.sourceRow(2).getByText('Enter a weight greater than 0'),
    ).toBeVisible();
    await expect(form.submitButton()).toBeDisabled();
    await form.setSourceWeight(2, '0.0000000001');
    await expect(form.submitButton()).toBeEnabled();
    await form.setSourceWeight(2, '1.5x');
    await expect(form.submitButton()).toBeDisabled();
    await form.setSourceWeight(2, '1.5');

    await form.removeSourceButton(2).click();
    await expect(form.sourceRows()).toHaveCount(1);
    await expect(
      page.getByText('Choose at least two entitlements to sum.'),
    ).toBeVisible();
    await expect(form.submitButton()).toBeDisabled();
    expect(writes).toHaveLength(0);

    await form.addSourceButton().click();
    await form.chooseSource(2, 'AI Credits');
    await expect(
      page.getByText('Choose at least two entitlements to sum.'),
    ).toHaveCount(0);
    await expect(form.submitButton()).toBeEnabled();
  });

  test('says what the API refused about the sources on the sources, in the words of the console', async ({
    page,
  }) => {
    const model = createCombinableEntitlementsModel();
    const form = new EntitlementFormDriver(page);
    const detail = 'source "ai-credits" is on a lifetime counter, where ...';
    model.setNextProblem('create', {
      code: 'CreateEntitlement.SourceWindowMismatch',
      detail,
      status: 422,
    });

    await installEntitlementAppMocks(page, model);
    await page.goto('/catalog/entitlements/new');
    await form.fill({ name: 'Credits' });
    await form.clickNext();
    await form.selectUsageSource('Combined');
    await form.chooseSource(1, 'Firecrawl Credits');
    await form.chooseSource(2, 'AI Credits');
    await form.submitButton().click();

    const sources = page.locator('[data-field-name="sources"]').first();
    await expect(sources).toContainText(
      'The sources do not share one usage window.',
    );
    await expect(sources).not.toContainText(detail);
    await expect(page).toHaveURL(/\/catalog\/entitlements\/new/);

    // The refusal is about what was typed: changing a source takes it back.
    await form.setSourceWeight(1, '2');
    await expect(sources).not.toContainText('do not share one usage window');
    await form.submitButton().click();
    await expect(page).toHaveURL('/catalog/entitlements/credits');
  });

  // A combined entitlement counts per instance, and the form locks the limit there: the API refuses
  // another scope on a creation, and there is no control the person could change to mend it. The
  // refusal is said above the buttons, which stay in view, and goes with the next send.
  test('says above the buttons that a combined entitlement counts per instance, in the words of the console', async ({
    page,
  }) => {
    const model = createCombinableEntitlementsModel();
    const form = new EntitlementFormDriver(page);
    const detail = 'limitScope must be INSTANCE for a combined entitlement';
    model.setNextProblem('create', {
      code: 'CreateEntitlement.CombinedLimitScopeMustBeInstance',
      detail,
      status: 422,
    });

    await installEntitlementAppMocks(page, model);
    await page.goto('/catalog/entitlements/new');
    await form.fill({ name: 'Credits' });
    await form.clickNext();
    await form.selectUsageSource('Combined');
    await form.chooseSource(1, 'Firecrawl Credits');
    await form.chooseSource(2, 'AI Credits');
    await form.submitButton().click();

    const refusal = page.getByTestId('entitlement-refusal');
    await expect(refusal).toContainText(
      'A combined entitlement counts per instance: it sums counters that apply to the whole instance.',
    );
    await expect(page.getByText(detail)).toHaveCount(0);
    await expect(refusal).toBeInViewport();
    const [refused, send] = await Promise.all([
      refusal.boundingBox(),
      form.submitButton().boundingBox(),
    ]);
    expect(refused!.y + refused!.height).toBeLessThanOrEqual(send!.y);
    await expect(page).toHaveURL(/\/catalog\/entitlements\/new/);

    // Nothing to change: it is sent again as it is, and the refusal goes.
    await form.submitButton().click();
    await expect(page).toHaveURL('/catalog/entitlements/credits');
  });
});

test.describe('reading a combined entitlement', () => {
  test('tells it from the others in the list, and in its page', async ({
    page,
  }) => {
    const model = createCombinedEntitlementModel();
    const list = new EntitlementsListDriver(page);

    await installEntitlementAppMocks(page, model);
    await list.goto();

    await expect(
      list.entitlementRow('Credits').getByText('Combined'),
    ).toBeVisible();
    await expect(
      list.entitlementRow('Firecrawl Credits').getByText('Calculated'),
    ).toBeVisible();

    await list.openEntitlement('Credits');
    await expect(page).toHaveURL('/catalog/entitlements/credits');
    const general = page.locator('[data-slot="card"]').filter({
      hasText: 'General Information',
    });
    await expect(general).toContainText('Usage source');
    await expect(general).toContainText('Combined');
    await expect(general).toContainText('Usage resets (from its sources)');

    // Where the sum comes from: its sources, with the rate each is summed at.
    const sources = page.locator('[data-slot="card"]').filter({
      has: page.getByRole('columnheader', { name: 'Weight' }),
    });
    await expect(sources).toContainText('Sources');
    await expect(sources).toContainText('Nothing is stored for the sum');
    await expect(sources.getByRole('row')).toHaveCount(3);
    await expect(
      sources.getByRole('row', { name: /AI Credits/ }),
    ).toContainText('0.6');
    await expect(
      sources.getByRole('row', { name: /Firecrawl Credits/ }),
    ).toContainText('0.4');

    await sources.getByRole('row', { name: /Firecrawl Credits/ }).click();
    await expect(page).toHaveURL('/catalog/entitlements/firecrawl-credits');
  });
});

// The usage source, the aggregation and the window of a combined entitlement are fixed: its
// page shows them as plain text. Its sources are a list, edited in a dialog of their own,
// opened from the Sources card, with the lines of the creation form.
test.describe('editing a combined entitlement', () => {
  test('shows where the usage comes from as plain text, and says before saving that new weights re-value the present', async ({
    page,
  }) => {
    const model = createCombinedEntitlementModel();
    const detail = new EntitlementDetailDriver(page);
    const form = new EntitlementFormDriver(page);
    const writes = recordWrites(page, /\/api\/entitlements\/credits$/);

    await installEntitlementAppMocks(page, model);
    await detail.goto('credits');
    await detail.expectLoaded('Credits');
    await expect(detail.generalCard()).toContainText('Combined');
    await expect(detail.generalCard()).toContainText('Sum');
    await expect(detail.fieldEditor('Edit usage reset')).toHaveCount(0);

    await detail.openSourcesDialog();
    // The sources come in the order the API lists them, alphabetically by slug.
    await expect(form.sourceRows()).toHaveCount(2);
    await expect(form.sourceEntitlement(1)).toContainText('AI Credits');
    await expect(form.sourceWeight(1)).toHaveValue('0.6');
    await expect(form.sourceEntitlement(2)).toContainText('Firecrawl Credits');
    await expect(form.sourceWeight(2)).toHaveValue('0.4');
    await expect(form.revalueHint()).toHaveCount(0);

    await form.setSourceWeight(1, '0.5');
    await expect(form.revalueHint()).toContainText(
      'Saving re-values the present',
    );
    // What is written the way the API writes it back is not a change.
    await form.setSourceWeight(1, '0.60');
    await expect(form.revalueHint()).toHaveCount(0);

    await form.setSourceWeight(1, '0.5');
    await form.setSourceWeight(2, '0.5');
    await detail.saveSourcesButton().click();

    await expectToast(page, 'Entitlement updated successfully');
    await expect(detail.sourcesDialog()).toHaveCount(0);
    await expect(page).toHaveURL('/catalog/entitlements/credits');
    const put = writes.find(({ method }) => method === 'PUT');
    expect(put?.body).toMatchObject({
      sources: [
        { entitlementSlug: 'ai-credits', weight: '0.5' },
        { entitlementSlug: 'firecrawl-credits', weight: '0.5' },
      ],
      usageSource: 'COMBINED_USAGE',
    });
    const stored = await page.evaluate(async () =>
      (await fetch('/api/entitlements/credits')).json(),
    );
    expect(stored.sources).toEqual([
      { entitlementSlug: 'ai-credits', weight: '0.5' },
      { entitlementSlug: 'firecrawl-credits', weight: '0.5' },
    ]);
    await expect(
      detail.sourcesCard().getByRole('row', { name: /AI Credits/ }),
    ).toContainText('0.5');
  });

  test('says what the API refused about the sources on the sources of the dialog, which stays open', async ({
    page,
  }) => {
    const model = createCombinedEntitlementModel();
    const detail = new EntitlementDetailDriver(page);
    const form = new EntitlementFormDriver(page);
    const refusal = 'source "ai-credits" is on a lifetime counter, where ...';
    model.setNextProblem('update', {
      code: 'UpdateEntitlement.SourceWindowMismatch',
      detail: refusal,
      status: 422,
    });

    await installEntitlementAppMocks(page, model);
    await detail.goto('credits');
    await detail.expectLoaded('Credits');
    await detail.openSourcesDialog();
    await form.setSourceWeight(1, '0.5');
    await detail.saveSourcesButton().click();

    const sources = detail
      .sourcesDialog()
      .locator('[data-field-name="sources"]')
      .first();
    await expect(sources).toContainText(
      'The sources do not share one usage window.',
    );
    await expect(sources).not.toContainText(refusal);
    await expect(detail.sourcesDialog()).toBeVisible();

    // The refusal is about what was typed: changing a source takes it back,
    // and the sources sent again are saved and the dialog closes.
    await form.setSourceWeight(1, '0.25');
    await expect(sources).not.toContainText('do not share one usage window');
    await detail.saveSourcesButton().click();
    await expectToast(page, 'Entitlement updated successfully');
    await expect(detail.sourcesDialog()).toHaveCount(0);
  });

  test('keeps its sources when it is renamed in place, which is not about them', async ({
    page,
  }) => {
    const model = createCombinedEntitlementModel();

    const detail = new EntitlementDetailDriver(page);

    await installEntitlementAppMocks(page, model);
    await detail.goto('credits');
    await detail.renameFromTitle('Credits', 'Credits (renamed)');

    // The PUT replaces the sources as a whole: a rename that left them out would be refused.
    const stored = await page.evaluate(async () =>
      (await fetch('/api/entitlements/credits')).json(),
    );
    expect(stored.name).toBe('Credits (renamed)');
    expect(stored.sources).toHaveLength(2);
    expect(stored.usageSource).toBe('COMBINED_USAGE');
  });

  test('moves to the window of its new sources, which the API derives', async ({
    page,
  }) => {
    const model = createMonthlyCombinedEntitlementModel();
    const detail = new EntitlementDetailDriver(page);
    const form = new EntitlementFormDriver(page);
    const writes = recordWrites(page, /\/api\/entitlements\/throughput$/);

    await installEntitlementAppMocks(page, model);
    await detail.goto('throughput');
    await detail.openSourcesDialog();
    await expect(form.combinedWindow()).toContainText('Every month');

    // A line offers what shares the window of the others: to leave the month, the others go first.
    await form.removeSourceButton(2).click();
    await form.chooseSource(1, 'Firecrawl Credits');
    await form.addSourceButton().click();
    await form.chooseSource(2, 'AI Credits');
    await expect(form.combinedWindow()).toContainText('Never (lifetime)');
    await detail.saveSourcesButton().click();
    await expectToast(page, 'Entitlement updated successfully');
    await expect(detail.sourcesDialog()).toHaveCount(0);

    // The window is not sent: the stored pair is the old one, and would be refused.
    const put = writes.find(({ method }) => method === 'PUT');
    expect(put?.body).not.toHaveProperty('resetPeriod');
    expect(put?.body).not.toHaveProperty('resetAnchor');
    const stored = await page.evaluate(async () =>
      (await fetch('/api/entitlements/throughput')).json(),
    );
    expect(stored.resetPeriod).toBeUndefined();
    expect(stored.sources).toEqual([
      { entitlementSlug: 'ai-credits', weight: '1' },
      { entitlementSlug: 'firecrawl-credits', weight: '1' },
    ]);
  });

  test('refuses a reset cadence on a source of a combined entitlement, which stays a lifetime counter', async ({
    page,
  }) => {
    const model = createCombinedEntitlementModel();
    const detail = new EntitlementDetailDriver(page);

    await installEntitlementAppMocks(page, model);
    await detail.goto('firecrawl-credits');
    await detail.expectLoaded('Firecrawl Credits');
    await detail.adoptResetPeriod('Every month', 'Calendar');

    // The API's reason is told, and the value goes back to what is stored.
    await expectErrorToast(page, 'whose sources share one window');
    await expect(detail.fieldEditor('Edit usage reset')).toHaveText(
      'Never (lifetime)',
    );
    const stored = await page.evaluate(async () =>
      (await fetch('/api/entitlements/firecrawl-credits')).json(),
    );
    expect(stored.resetPeriod).toBeUndefined();
  });
});
