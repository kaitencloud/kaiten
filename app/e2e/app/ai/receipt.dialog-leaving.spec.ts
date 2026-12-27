import type { Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectEntryBelow,
  expectOnlyEntry,
} from '../_support/assertions/history';
import { pressTwiceInOneFrame } from '../_support/assertions/requests';
import { AiUsageDriver } from '../_support/drivers/ai-usage.driver';
import { InstanceDetailDriver } from '../_support/drivers/instance-detail.driver';
import { installAiWorldMocks } from '../_support/mocks/install-ai-app-mocks';
import { createAiWorldModels } from './ai.scenarios';

// How a person leaves the charge receipt of an inference. It is a sheet that a search parameter of
// the AI usage tab opens (`?receipt=<transaction>`), and it writes nothing. It is left by going
// back to where it was opened from, so that the back button never opens a receipt that is done
// with: the tab, which is in the history once. The tab is a tab of the instance like the others,
// reached from its Overview, and it is also reached by its address alone: then the tab is the
// first entry of the console, and the receipt, opened from a row, is left for it. A receipt opened
// by its address alone has nothing of the console below it: it takes the place of its own entry
// with the tab, without the parameter.

const ACME = '/customers/instances/acme-production';
const USAGE = `${ACME}/ai-usage`;

type Way = 'Close' | 'Escape' | 'Outside';

const WAYS: readonly Way[] = ['Close', 'Escape', 'Outside'];

/** Closes the receipt by its button, the Escape key or a press outside it, and waits for it to be gone. */
async function close(page: Page, way: Way) {
  const usage = new AiUsageDriver(page);

  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else if (way === 'Outside') {
    await usage.pressOutside();
  } else {
    await usage.receiptButton(/^Close$/).click();
  }
  await expect(usage.receipt()).toHaveCount(0);
}

/** The AI usage tab, reached from the Overview of the instance: the Overview is below it. */
async function arriveOnTheTab(page: Page) {
  await arriveFromAnotherPage(page, ACME, async () => {
    await new InstanceDetailDriver(page).openTab('AI usage');
    await expect(page).toHaveURL(USAGE);
  });
  await expect(new AiUsageDriver(page).feedRow('txn_acme_003')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await installAiWorldMocks(page, createAiWorldModels());
});

test.describe('the charge receipt, opened from the row of the feed on the tab reached from the Overview', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the tab, and the back button leaves the tab for the page before it`, async ({
      page,
    }) => {
      const usage = new AiUsageDriver(page);
      await arriveOnTheTab(page);
      await usage.openReceipt('txn_acme_003');
      await expect(page).toHaveURL(`${USAGE}?receipt=txn_acme_003`);

      await close(page, way);

      await expect(page).toHaveURL(USAGE);
      await expect(usage.feedRow('txn_acme_003')).toBeVisible();
      await expect(
        usage
          .feed()
          .getByRole('button', { name: 'Open the receipt of txn_acme_003' }),
      ).toBeFocused();
      await expectBackLeavesFor(page, ACME);
      await new InstanceDetailDriver(page).expectLoaded('Acme Production');
    });
  }

  test('keeps the filters of the feed when it is left, and the back button leaves the tab for the page before it', async ({
    page,
  }) => {
    const usage = new AiUsageDriver(page);
    await arriveOnTheTab(page);
    await usage.chooseFilter('Authorization', 'Not authorized');
    await expect(page).toHaveURL(`${USAGE}?auth=no`);
    await usage.openReceipt('txn_acme_008');
    await expect(page).toHaveURL(`${USAGE}?auth=no&receipt=txn_acme_008`);

    await close(page, 'Close');

    await expect(page).toHaveURL(`${USAGE}?auth=no`);
    await expect(usage.feedRow('txn_acme_008')).toBeVisible();
    await expectBackLeavesFor(page, ACME);
    await new InstanceDetailDriver(page).expectLoaded('Acme Production');
  });

  test('is left once by a Close pressed twice in one task: the page before the tab is still one step back', async ({
    page,
  }) => {
    const usage = new AiUsageDriver(page);
    await arriveOnTheTab(page);
    await usage.openReceipt('txn_acme_003');

    await pressTwiceInOneFrame(usage.receiptButton(/^Close$/));

    await expect(usage.receipt()).toHaveCount(0);
    await expect(page).toHaveURL(USAGE);
    await expect(usage.feedRow('txn_acme_003')).toBeVisible();
    await expectBackLeavesFor(page, ACME);
    await new InstanceDetailDriver(page).expectLoaded('Acme Production');
  });
});

test.describe('the charge receipt, opened from the row of the feed on the tab opened by its address', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the tab, which is the first entry of the console, and the back button leaves it`, async ({
      page,
    }) => {
      const usage = new AiUsageDriver(page);
      await usage.goto('acme-production');
      await usage.openReceipt('txn_acme_003');
      await expect(page).toHaveURL(`${USAGE}?receipt=txn_acme_003`);
      // The tab is below the receipt.
      await expectEntryBelow(page);

      await close(page, way);

      await expect(page).toHaveURL(USAGE);
      await expect(usage.feedRow('txn_acme_003')).toBeVisible();
      await expect(
        usage
          .feed()
          .getByRole('button', { name: 'Open the receipt of txn_acme_003' }),
      ).toBeFocused();
      await expectOnlyEntry(page);
    });
  }

  test('is closed by the back button, and the tab is the page it leads to', async ({
    page,
  }) => {
    const usage = new AiUsageDriver(page);
    await usage.goto('acme-production');
    await usage.openReceipt('txn_acme_003');

    await page.goBack();

    await expect(usage.receipt()).toHaveCount(0);
    await expect(page).toHaveURL(USAGE);
    await expect(
      usage
        .feed()
        .getByRole('button', { name: 'Open the receipt of txn_acme_003' }),
    ).toBeFocused();
    await expectOnlyEntry(page);
  });
});

test.describe('the charge receipt, opened by its address', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the tab, which is then the only entry of the console`, async ({
      page,
    }) => {
      const usage = new AiUsageDriver(page);
      await usage.goto('acme-production', '?receipt=txn_acme_004');
      await expect(usage.receipt()).toContainText('txn_acme_004');

      await close(page, way);

      await expect(page).toHaveURL(USAGE);
      await expect(usage.feedRow('txn_acme_004')).toBeVisible();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Acme Production' }),
      ).toBeFocused();
      await expectOnlyEntry(page);
    });
  }

  test('keeps the other parameters of the address when it is left', async ({
    page,
  }) => {
    const usage = new AiUsageDriver(page);
    await usage.goto(
      'acme-production',
      '?pool=ai-credits&receipt=txn_acme_004',
    );
    await expect(usage.receipt()).toContainText('txn_acme_004');

    await close(page, 'Close');

    await expect(page).toHaveURL(`${USAGE}?pool=ai-credits`);
    await expectOnlyEntry(page);
  });
});
