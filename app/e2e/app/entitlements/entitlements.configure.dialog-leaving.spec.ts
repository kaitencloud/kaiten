import type { Page } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
} from '../_support/assertions/history';
import {
  delayRequests,
  pressTwiceInOneFrame,
} from '../_support/assertions/requests';
import { EntitlementDetailDriver } from '../_support/drivers/entitlement-detail.driver';
import { EntitlementFormDriver } from '../_support/drivers/entitlement-form.driver';
import { EntitlementsListDriver } from '../_support/drivers/entitlements-list.driver';
import { installAiWorldMocks } from '../_support/mocks/install-ai-app-mocks';
import { installEntitlementAppMocks } from '../_support/mocks/install-entitlement-app-mocks';
import { createAiWorldModels } from '../ai/ai.scenarios';
import { createEntitlementsListModel } from './entitlements.scenarios';

// How a person leaves the dialog that changes an entitlement. The dialog is the `mode=configure`
// search parameter of the entitlement's page, over whichever tab of it the person is on, and is
// left by going back to where it was opened from, so that the back button never opens a dialog
// that is done with and the page it leads to is in the history once. A dialog opened by its
// address alone has nothing below it: it takes the place of its own entry with the page drawn
// beneath it. A write that is on its way when the back button is pressed leaves the person where
// they went, and a dialog that is left twice before the browser has gone back is left once. The
// dialog of an AI credit pool asks before it discards what was typed.
//
// A write whose answer comes after the person went back to a page without the dialog leaves them
// there, and the spec shows where they are. It cannot show that the close then navigates nowhere:
// a navigation to the page they are on leaves the same address and the same entries. That is
// proved in `src/routes/catalog/-configure-dialogs.test.tsx`, with an answer that comes while the
// page they went back to loads, where the history is the test's.

const WRITES = /^\/api\/entitlements(\/.*)?$/;

const LIST = '/catalog/entitlements';
const ANALYTICS = `${LIST}/advanced-analytics`;
const API_CALLS = `${LIST}/api-calls`;
const AI_CREDITS = `${LIST}/ai-credits`;

type Way = 'Cancel' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Escape'];

/** The page of an entitlement, reached by its row in the list: the list is below it. */
async function arriveOnTheEntitlement(page: Page, name: string, loaded = name) {
  const list = new EntitlementsListDriver(page);

  await arriveFromAnotherPage(page, LIST, () => list.openEntitlement(name));
  await new EntitlementDetailDriver(page).expectLoaded(loaded);
}

/** Closes the open dialog, by its Cancel button or the Escape key, and waits for it to be gone. */
async function close(page: Page, form: EntitlementFormDriver, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else {
    await form.cancelButton().click();
  }
  await form.expectDialogClosed();
}

/** Renames the boolean entitlement of the dialog, which has one step, and sends it. */
async function renameAnalytics(form: EntitlementFormDriver) {
  await form.fill({ name: 'Advanced Analytics Plus' });
  await form.updateButton().click();
}

test.describe('the dialog that changes an entitlement, opened from its page', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the page it was opened from, and the back button leaves that page for the list`, async ({
      page,
    }) => {
      const detail = new EntitlementDetailDriver(page);
      const form = new EntitlementFormDriver(page);
      await installEntitlementAppMocks(page, createEntitlementsListModel());
      await arriveOnTheEntitlement(page, 'Advanced Analytics');
      await detail.startEdit();
      await form.expectDialogOpen('Edit Entitlement');
      await expect(page).toHaveURL(`${ANALYTICS}?mode=configure`);

      await close(page, form, way);

      await expect(page).toHaveURL(ANALYTICS);
      await detail.expectLoaded('Advanced Analytics');
      await expectBackLeavesFor(page, LIST);
      await new EntitlementsListDriver(page).expectLoaded();
    });
  }

  test('is left by a save for the page it was opened from, which shows what was saved, and the back button leaves that page for the list', async ({
    page,
  }) => {
    const detail = new EntitlementDetailDriver(page);
    const form = new EntitlementFormDriver(page);
    await installEntitlementAppMocks(page, createEntitlementsListModel());
    await arriveOnTheEntitlement(page, 'Advanced Analytics');
    await detail.startEdit();
    await form.expectDialogOpen('Edit Entitlement');

    await renameAnalytics(form);

    await expectToast(page, 'Entitlement updated successfully');
    await form.expectDialogClosed();
    await expect(page).toHaveURL(ANALYTICS);
    await detail.expectLoaded('Advanced Analytics Plus');
    await expectBackLeavesFor(page, LIST);
    await new EntitlementsListDriver(page).expectLoaded();
  });
});

test.describe('the dialog that changes an entitlement, opened by its address', () => {
  test('is left with Cancel for the page of the entitlement, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new EntitlementFormDriver(page);
    await installEntitlementAppMocks(page, createEntitlementsListModel());
    await page.goto(`${ANALYTICS}?mode=configure`);
    await form.expectDialogOpen('Edit Entitlement');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(ANALYTICS);
    await new EntitlementDetailDriver(page).expectLoaded('Advanced Analytics');
    await expectOnlyEntry(page);
  });

  test('is left by a save for the page of the entitlement, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new EntitlementFormDriver(page);
    await installEntitlementAppMocks(page, createEntitlementsListModel());
    await page.goto(`${ANALYTICS}?mode=configure`);
    await form.expectDialogOpen('Edit Entitlement');

    await renameAnalytics(form);

    await expectToast(page, 'Entitlement updated successfully');
    await expect(page).toHaveURL(ANALYTICS);
    await new EntitlementDetailDriver(page).expectLoaded(
      'Advanced Analytics Plus',
    );
    await form.expectDialogClosed();
    await expectOnlyEntry(page);
  });

  test('over a tab of the page is left for that tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new EntitlementFormDriver(page);
    await installEntitlementAppMocks(page, createEntitlementsListModel());
    await page.goto(`${API_CALLS}/usage?mode=configure`);
    await form.expectDialogOpen('Edit Entitlement');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(`${API_CALLS}/usage`);
    await new EntitlementDetailDriver(page).expectLoaded('API Calls');
    await expectOnlyEntry(page);
  });

  test('keeps the other parameters of the address when it is left, for a page that is then the only entry of the console', async ({
    page,
  }) => {
    const form = new EntitlementFormDriver(page);
    await installEntitlementAppMocks(page, createEntitlementsListModel());
    await page.goto(`${ANALYTICS}?mode=configure&ref=mail`);
    await form.expectDialogOpen('Edit Entitlement');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(`${ANALYTICS}?ref=mail`);
    await new EntitlementDetailDriver(page).expectLoaded('Advanced Analytics');
    await expectOnlyEntry(page);
  });
});

test.describe('the dialog that changes an AI credit pool', () => {
  test('asks before it is left with changes that were typed, and goes back to the page it was opened from once they are discarded', async ({
    page,
  }) => {
    const detail = new EntitlementDetailDriver(page);
    const form = new EntitlementFormDriver(page);
    await installAiWorldMocks(page, createAiWorldModels());
    await arriveOnTheEntitlement(page, 'AI credits');
    await detail.startEdit();
    await form.expectDialogOpen('Edit Entitlement');
    await form.fill({ name: 'AI credits plus' });

    await form.cancelButton().click();

    await expect(form.discardQuestion()).toBeVisible();
    await expect(page).toHaveURL(`${AI_CREDITS}?mode=configure`);
    // Keeping the changes keeps the dialog, and the next attempt to leave it asks the question too.
    await form.declineDiscard().click();
    await expect(form.discardQuestion()).toHaveCount(0);
    await expect(form.nameField()).toHaveValue('AI credits plus');
    await expect(page).toHaveURL(`${AI_CREDITS}?mode=configure`);
    await page.keyboard.press('Escape');
    await expect(form.discardQuestion()).toBeVisible();
    await form.confirmDiscard().click();

    await form.expectDialogClosed();
    await expect(page).toHaveURL(AI_CREDITS);
    await detail.expectLoaded('AI credits');
    await expectBackLeavesFor(page, LIST);
    await new EntitlementsListDriver(page).expectLoaded();
  });

  test('is left without a question when nothing was typed, and goes back to the page it was opened from', async ({
    page,
  }) => {
    const detail = new EntitlementDetailDriver(page);
    const form = new EntitlementFormDriver(page);
    await installAiWorldMocks(page, createAiWorldModels());
    await arriveOnTheEntitlement(page, 'AI credits');
    await detail.startEdit();
    await form.expectDialogOpen('Edit Entitlement');

    await form.cancelButton().click();

    await form.expectDialogClosed();
    await expect(page).toHaveURL(AI_CREDITS);
    await expectBackLeavesFor(page, LIST);
  });

  test('is left for the page of the pool, which is then the only entry of the console, once the changes are discarded', async ({
    page,
  }) => {
    const detail = new EntitlementDetailDriver(page);
    const form = new EntitlementFormDriver(page);
    await installAiWorldMocks(page, createAiWorldModels());
    await page.goto(`${AI_CREDITS}?mode=configure`);
    await form.expectDialogOpen('Edit Entitlement');
    await form.fill({ name: 'AI credits plus' });

    await form.cancelButton().click();

    await expect(form.discardQuestion()).toBeVisible();
    await form.confirmDiscard().click();

    await form.expectDialogClosed();
    await expect(page).toHaveURL(AI_CREDITS);
    await detail.expectLoaded('AI credits');
    await expectOnlyEntry(page);
  });
});

test.describe('a dialog that is left twice before the browser has gone back', () => {
  test('is left once by a Cancel pressed twice in one task: the page before the entitlement is still one step back', async ({
    page,
  }) => {
    const detail = new EntitlementDetailDriver(page);
    const form = new EntitlementFormDriver(page);
    await installEntitlementAppMocks(page, createEntitlementsListModel());
    await arriveOnTheEntitlement(page, 'Advanced Analytics');
    await detail.startEdit();
    await form.expectDialogOpen('Edit Entitlement');

    await pressTwiceInOneFrame(form.cancelButton());

    await form.expectDialogClosed();
    await expect(page).toHaveURL(ANALYTICS);
    await detail.expectLoaded('Advanced Analytics');
    await expectBackLeavesFor(page, LIST);
    await new EntitlementsListDriver(page).expectLoaded();
  });
});

test.describe('a change that is on its way', () => {
  test('leaves the person on the list they went back to when the answer comes after the back button, which still tells them: a toast, and the name saved', async ({
    page,
  }) => {
    const detail = new EntitlementDetailDriver(page);
    const form = new EntitlementFormDriver(page);
    const list = new EntitlementsListDriver(page);
    const writes = recordWrites(page, WRITES);
    // Long enough for the person to go back, two pages, before the answer.
    await delayRequests(page, {
      methods: ['PUT'],
      ms: 1500,
      pathname: /^\/api\/entitlements\/[^/]+$/,
    });
    await installEntitlementAppMocks(page, createEntitlementsListModel());
    await arriveOnTheEntitlement(page, 'Advanced Analytics');
    await detail.startEdit();
    await form.expectDialogOpen('Edit Entitlement');
    await renameAnalytics(form);

    await page.evaluate(() => window.history.go(-2));

    await form.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await list.expectLoaded();
    // The answer comes: the list shows what was saved, and nothing takes the person to the entitlement.
    await expectToast(page, 'Entitlement updated successfully');
    await list.expectEntitlementVisible('Advanced Analytics Plus');
    await expect(page).toHaveURL(LIST);
    await form.expectDialogClosed();
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });
});
