import type { Page } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
} from '../_support/assertions/history';
import {
  delayRequests,
  holdRequests,
  pressTwiceInOneFrame,
} from '../_support/assertions/requests';
import { expectDialogClosed } from '../_support/assertions/toast';
import { IntegrationsNavDriver } from '../_support/drivers/integrations-nav.driver';
import { PublishableKeysDriver } from '../_support/drivers/publishable-keys.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installServiceAccountStub } from '../_support/mocks/install-integration-stubs';
import {
  createNumericIdPublishableKeyModel,
  createPublishableKeysBillingModel,
  createSdkServiceAccount,
} from './integrations.scenarios';

// How a person leaves the dialogs of the publishable keys: the one that issues a key, which ends
// on the key itself, and the one that changes a key. Each has an address of its own and is drawn
// over the list of keys, and is left by going back to where it was opened from, so that the back
// button never opens a dialog that is done with. A dialog opened by its address alone has nothing
// below it: it takes the place of its own entry with the list, with the search the address had.
// While a key is being issued or was not copied, every way out of the dialog but its Done button
// asks first, the back button included, and is taken by the rule once the person says so. A change
// that is on its way when the back button is pressed leaves the person where they went, and a dialog
// that is left twice before the browser has gone back is left once.

const WRITES = /^\/api\/publishable-keys(\/.*)?$/;

const ISSUE = /^\/api\/publishable-keys$/;

const KEYS = '/integrations/publishable-keys';
const ACCOUNTS = '/integrations/service-accounts';

type Way = 'Cancel' | 'Close' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Close', 'Escape'];

/** The list of keys, reached by the navigation from the service accounts: that page is below it. */
async function arriveOnTheKeys(page: Page) {
  const nav = new IntegrationsNavDriver(page);
  const keys = new PublishableKeysDriver(page);

  await installServiceAccountStub(page, createSdkServiceAccount());
  await arriveFromAnotherPage(page, ACCOUNTS, async () => {
    await nav.open();
    await nav.entry('Publishable keys').click();
    await keys.expectLoaded();
  });
}

/** Closes the open dialog, by its Cancel button, its cross or the Escape key, and waits for it to be gone. */
async function close(page: Page, keys: PublishableKeysDriver, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else if (way === 'Close') {
    await keys.closeButton().click();
  } else {
    await keys.cancelButton().click();
  }
  await keys.expectDialogClosed();
}

test.describe('the dialog that issues a key, opened from the list', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the list, and the back button leaves the list for the page before it`, async ({
      page,
    }) => {
      const keys = new PublishableKeysDriver(page);
      await installBillingAppMocks(page, createPublishableKeysBillingModel());
      await arriveOnTheKeys(page);
      await keys.newKey().click();
      await keys.expectDialogOpen('New publishable key');
      await expect(page).toHaveURL(`${KEYS}/new`);

      await close(page, keys, way);

      await expect(page).toHaveURL(KEYS);
      await keys.expectLoaded();
      await expectBackLeavesFor(page, ACCOUNTS);
    });
  }

  test('is left by its Done button once the key is shown, for the list, which shows the key issued, and the back button leaves the list for the page before it', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    const writes = recordWrites(page, WRITES);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await arriveOnTheKeys(page);
    await keys.newKey().click();
    await keys.fill({ label: 'Checkout', origins: ['https://shop.acme.test'] });
    await keys.createButton().click();
    await expect(keys.createdKey()).toHaveValue('pk_test_key_0001');
    // The key is shown on the address of the dialog: nothing has left it.
    await expect(page).toHaveURL(`${KEYS}/new`);

    await keys.done().click();

    await keys.expectDialogClosed();
    await expect(page).toHaveURL(KEYS);
    await expect(keys.row('Checkout')).toContainText('…0001');
    expect(writes).toHaveLength(1);
    await expectBackLeavesFor(page, ACCOUNTS);
    await expect(page.locator('body')).not.toContainText('pk_test_key_0001');
  });

  test('asks before a key that was not copied is dismissed, stays on the dialog when the person goes back to the key, and leaves for the list once they say so', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await arriveOnTheKeys(page);
    await keys.newKey().click();
    await keys.fill({ label: 'Checkout' });
    await keys.createButton().click();
    await expect(keys.createdKey()).toHaveValue('pk_test_key_0001');

    await page.keyboard.press('Escape');
    await expect(keys.leaveQuestion()).toBeVisible();
    await keys
      .leaveQuestion()
      .getByRole('button', { name: 'Back to the key' })
      .click();
    await expect(keys.leaveQuestion()).toHaveCount(0);
    await expect(keys.createdKey()).toHaveValue('pk_test_key_0001');
    await expect(page).toHaveURL(`${KEYS}/new`);

    await keys.closeButton().click();
    await keys
      .leaveQuestion()
      .getByRole('button', { name: 'Close without copying' })
      .click();

    await keys.expectDialogClosed();
    await expect(page).toHaveURL(KEYS);
    await expect(page.locator('body')).not.toContainText('pk_test_key_0001');
    await expectBackLeavesFor(page, ACCOUNTS);
  });

  test('leaves for the list at a dismissal after the key was copied, with no question', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await arriveOnTheKeys(page);
    await keys.newKey().click();
    await keys.fill({ label: 'Checkout' });
    await keys.createButton().click();
    await expect(keys.createdKey()).toHaveValue('pk_test_key_0001');
    await keys.copyKey().click();
    await expectToast(page, 'Key copied');

    await page.keyboard.press('Escape');

    await keys.expectDialogClosed();
    await expect(keys.leaveQuestion()).toHaveCount(0);
    await expect(page).toHaveURL(KEYS);
    await expectBackLeavesFor(page, ACCOUNTS);
  });

  test('is left with Cancel for the list, where the toast of the entries discarded brings them back on the dialog, which the back button leaves for the list', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await arriveOnTheKeys(page);
    await keys.newKey().click();
    await keys.fill({ label: 'Checkout' });

    await close(page, keys, 'Cancel');

    await expect(page).toHaveURL(KEYS);
    await page
      .locator('[data-sonner-toast]')
      .filter({ hasText: 'Entries discarded' })
      .getByRole('button', { name: 'Undo' })
      .click();
    await expect(page).toHaveURL(`${KEYS}/new`);
    await expect(keys.labelField()).toHaveValue('Checkout');
    await expectBackLeavesFor(page, KEYS);
  });

  test('keeps the search of the list when it is left, whether it was opened with the revoked keys listed or not', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await arriveOnTheKeys(page);
    // The switch rewrites the address in place: the entry below the list is still the same.
    await keys.includeRevoked().click();
    await expect(page).toHaveURL(`${KEYS}?includeRevoked=true`);
    await keys.newKey().click();
    await keys.expectDialogOpen('New publishable key');

    await close(page, keys, 'Cancel');

    await expect(page).toHaveURL(`${KEYS}?includeRevoked=true`);
    await expect(keys.row('Legacy checkout')).toBeVisible();
    await expectBackLeavesFor(page, ACCOUNTS);
  });
});

test.describe('the dialog that changes a key, opened from the list', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the list, and the back button leaves the list for the page before it`, async ({
      page,
    }) => {
      const keys = new PublishableKeysDriver(page);
      await installBillingAppMocks(page, createPublishableKeysBillingModel());
      await arriveOnTheKeys(page);
      await keys.editLink('pricing').click();
      await keys.expectDialogOpen('Edit pricing');
      await expect(page).toHaveURL(`${KEYS}/pk-1/edit`);

      await close(page, keys, way);

      await expect(page).toHaveURL(KEYS);
      await keys.expectLoaded();
      await expectBackLeavesFor(page, ACCOUNTS);
    });
  }

  test('is left by a save for the list, which shows what was saved, and the back button leaves the list for the page before it', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    const writes = recordWrites(page, WRITES);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await arriveOnTheKeys(page);
    await keys.editLink('pricing').click();
    await keys.fill({ label: 'pricing page' });

    await keys.saveButton().click();

    await expectToast(page, 'pricing page saved');
    await keys.expectDialogClosed();
    await expect(page).toHaveURL(KEYS);
    await expect(keys.row('pricing page')).toContainText('…a1B2');
    expect(writes).toHaveLength(1);
    await expectBackLeavesFor(page, ACCOUNTS);
  });

  test('keeps the search of the list when it is left, and the revoked keys stay listed', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await arriveOnTheKeys(page);
    await keys.includeRevoked().click();
    await expect(page).toHaveURL(`${KEYS}?includeRevoked=true`);
    await keys.editLink('pricing').click();
    await expect(page).toHaveURL(`${KEYS}/pk-1/edit?includeRevoked=true`);

    await close(page, keys, 'Cancel');

    await expect(page).toHaveURL(`${KEYS}?includeRevoked=true`);
    await expect(keys.row('Legacy checkout')).toBeVisible();
  });
});

test.describe('a dialog of the publishable keys opened by its address', () => {
  test('that issues a key is left with Cancel for the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await page.goto(`${KEYS}/new`);
    await keys.expectDialogOpen('New publishable key');

    await close(page, keys, 'Cancel');

    await expect(page).toHaveURL(KEYS);
    await keys.expectLoaded();
    await expectOnlyEntry(page);
  });

  test('that issues a key is left by its Done button for the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await page.goto(`${KEYS}/new`);
    await keys.fill({ label: 'Checkout' });
    await keys.createButton().click();
    await expect(keys.createdKey()).toBeVisible();

    await keys.done().click();

    await expect(page).toHaveURL(KEYS);
    await expect(keys.row('Checkout')).toBeVisible();
    await keys.expectDialogClosed();
    await expectOnlyEntry(page);
  });

  test('that issues a key keeps the other parameters of the address when it is left', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await page.goto(`${KEYS}/new?includeRevoked=true`);
    await keys.expectDialogOpen('New publishable key');

    await close(page, keys, 'Escape');

    await expect(page).toHaveURL(`${KEYS}?includeRevoked=true`);
    await expect(keys.row('Legacy checkout')).toBeVisible();
    await expectOnlyEntry(page);
  });

  test('that changes a key is left with Cancel for the list, with the search of the address, which is then the only entry of the console', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await page.goto(`${KEYS}/pk-1/edit?includeRevoked=true`);
    await keys.expectDialogOpen('Edit pricing');

    await close(page, keys, 'Cancel');

    await expect(page).toHaveURL(`${KEYS}?includeRevoked=true`);
    await expect(keys.row('Legacy checkout')).toBeVisible();
    await expectOnlyEntry(page);
  });

  test('that changes a key is left by a save for the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await page.goto(`${KEYS}/pk-1/edit`);
    await keys.fill({ label: 'pricing page' });

    await keys.saveButton().click();

    await expectToast(page, 'pricing page saved');
    await expect(page).toHaveURL(KEYS);
    await expect(keys.row('pricing page')).toBeVisible();
    await keys.expectDialogClosed();
    await expectOnlyEntry(page);
  });

  test('that changes a key that was revoked is a redirect: the list takes the place of its entry, and the person is not thrown out of the page', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());

    await page.goto(`${KEYS}/pk-2/edit`);

    await expect(page).toHaveURL(KEYS);
    await keys.expectLoaded();
    await keys.expectDialogClosed();
    await expectOnlyEntry(page);
  });
});

// Addresses that the router matches as the route's own, and that the route does not write.
const ODD_ADDRESSES = [
  {
    how: 'in other capitals',
    issue: '/Integrations/Publishable-Keys/New',
    change: '/Integrations/Publishable-Keys/pk-1/Edit',
  },
  {
    how: 'with two slashes at the end',
    issue: `${KEYS}/new//`,
    change: `${KEYS}/pk-1/edit//`,
  },
] as const;

for (const { change, how, issue } of ODD_ADDRESSES) {
  test.describe(`a dialog of the publishable keys opened by an address typed ${how}, which the router matches as well`, () => {
    test('that issues a key is left with Cancel for the list, which is then the only entry of the console', async ({
      page,
    }) => {
      const keys = new PublishableKeysDriver(page);
      await installBillingAppMocks(page, createPublishableKeysBillingModel());
      await page.goto(issue);
      await keys.expectDialogOpen('New publishable key');

      await close(page, keys, 'Cancel');

      await expect(page).toHaveURL(KEYS);
      await keys.expectLoaded();
      await expectOnlyEntry(page);
    });

    test('that changes a key is left with Cancel for the list, then by a save that is sent once', async ({
      page,
    }) => {
      const keys = new PublishableKeysDriver(page);
      const writes = recordWrites(page, WRITES);
      await installBillingAppMocks(page, createPublishableKeysBillingModel());
      await page.goto(change);
      await keys.expectDialogOpen('Edit pricing');
      await close(page, keys, 'Cancel');
      await expect(page).toHaveURL(KEYS);

      await page.goto(change);
      await keys.fill({ label: 'pricing page' });
      await keys.saveButton().click();

      await expectToast(page, 'pricing page saved');
      await expect(page).toHaveURL(KEYS);
      await keys.expectDialogClosed();
      expect(writes).toHaveLength(1);
    });
  });
}

test.describe('the dialog that changes a key whose id reads as a number', () => {
  test('is left with Cancel for the list when it is opened from the list', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createNumericIdPublishableKeyModel());
    await arriveOnTheKeys(page);
    await keys.editLink('Year key').click();
    await keys.expectDialogOpen('Edit Year key');
    await expect(page).toHaveURL(`${KEYS}/2024/edit`);

    await close(page, keys, 'Cancel');

    await expect(page).toHaveURL(KEYS);
    await expectBackLeavesFor(page, ACCOUNTS);
  });

  test('is left with Cancel for the list, which is then the only entry of the console, when its address is opened', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createNumericIdPublishableKeyModel());
    await page.goto(`${KEYS}/2024/edit`);
    await keys.expectDialogOpen('Edit Year key');

    await close(page, keys, 'Cancel');

    await expect(page).toHaveURL(KEYS);
    await keys.expectLoaded();
    await expectOnlyEntry(page);
  });
});

test.describe('a dialog of the publishable keys that is left twice before the browser has gone back', () => {
  test('that issues a key is left once by a Cancel pressed twice in one task: the page before the list is still one step back', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await arriveOnTheKeys(page);
    await keys.newKey().click();
    await keys.expectDialogOpen('New publishable key');

    await pressTwiceInOneFrame(keys.cancelButton());

    await keys.expectDialogClosed();
    await expect(page).toHaveURL(KEYS);
    await expectBackLeavesFor(page, ACCOUNTS);
  });

  test('that changes a key is left once by a Cancel pressed twice in one task: the page before the list is still one step back', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await arriveOnTheKeys(page);
    await keys.editLink('pricing').click();
    await keys.expectDialogOpen('Edit pricing');

    await pressTwiceInOneFrame(keys.cancelButton());

    await keys.expectDialogClosed();
    await expect(page).toHaveURL(KEYS);
    await expectBackLeavesFor(page, ACCOUNTS);
  });
});

test.describe('a write of a dialog of the publishable keys that is on its way', () => {
  test('leaves the person on the list when the back button is pressed before the answer of a change, which still tells them: a toast, and the label in the list', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    const writes = recordWrites(page, WRITES);
    await delayRequests(page, {
      ms: 1500,
      pathname: /^\/api\/publishable-keys\/pk-1$/,
    });
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    // The page has the service accounts below the list: the back button could lead further than it.
    await arriveOnTheKeys(page);
    await keys.editLink('pricing').click();
    await keys.fill({ label: 'pricing page' });
    await keys.saveButton().click();

    await page.goBack();

    await keys.expectDialogClosed();
    await expect(page).toHaveURL(KEYS);
    await keys.expectLoaded();
    // The answer comes: the list shows what was saved, and the person is still on it.
    await expectToast(page, 'pricing page saved');
    await expect(keys.row('pricing page')).toBeVisible();
    await expect(page).toHaveURL(KEYS);
    await keys.expectDialogClosed();
    expect(writes).toHaveLength(1);
  });

  test('leaves the person on the page they went back to when the answer of a change comes while that page is still loading: a toast, and nothing more', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    const writes = recordWrites(page, WRITES);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await arriveOnTheKeys(page);
    await keys.editLink('pricing').click();
    // The document is reloaded, so that it has read nothing of the service accounts: going back
    // to their page waits for the API.
    const change = await holdRequests(page, {
      pathname: /^\/api\/publishable-keys\/pk-1$/,
    });
    const accountsPage = await holdRequests(page, {
      methods: ['GET'],
      pathname: /^\/api\/service-accounts$/,
    });
    await page.reload();
    await keys.expectDialogOpen('Edit pricing');
    await keys.fill({ label: 'pricing page' });
    await keys.saveButton().click();
    await expect.poll(change.reached).toBe(1);

    // Two pages back: the service accounts, which wait for the API.
    await page.evaluate(() => window.history.go(-2));
    await expect.poll(accountsPage.reached).toBeGreaterThan(0);

    // The answer comes while that page loads: nothing takes the person to the list.
    await change.release();
    await expectToast(page, 'pricing page saved');
    await expect(page).toHaveURL(ACCOUNTS);
    await accountsPage.release();
    await expect(page).toHaveURL(ACCOUNTS);
    await keys.expectDialogClosed();
    expect(writes).toHaveLength(1);
  });
});

/**
 * The list is what is shown, with nothing over it. Its heading is what proves it: the address is
 * the list's as soon as the back button is pressed, and the question about a key that is shown
 * hides the dialog beneath it.
 */
async function expectTheList(page: Page, keys: PublishableKeysDriver) {
  await keys.expectLoaded();
  await expect(page).toHaveURL(KEYS);
  await expectDialogClosed(page);
}

/** Opens the dialog from the list and sends the issue of a key labelled Checkout. */
async function sendIssue(keys: PublishableKeysDriver) {
  await keys.newKey().click();
  await keys.fill({ label: 'Checkout' });
  await keys.createButton().click();
}

test.describe('the back button of the browser on the dialog that issues a key', () => {
  test('asks before a key that was not copied is left, keeps the same key for a person who goes back to it, and leaves for the list once they say so', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await arriveOnTheKeys(page);
    await sendIssue(keys);
    await expect(keys.createdKey()).toHaveValue('pk_test_key_0001');

    await page.goBack();
    await keys
      .leaveQuestion()
      .getByRole('button', { name: 'Back to the key' })
      .click();

    await expect(keys.leaveQuestion()).toHaveCount(0);
    await expect(keys.createdKey()).toHaveValue('pk_test_key_0001');
    await expect(page).toHaveURL(`${KEYS}/new`);

    await page.goBack();
    await keys
      .leaveQuestion()
      .getByRole('button', { name: 'Close without copying' })
      .click();

    await expectTheList(page, keys);
    await expectBackLeavesFor(page, ACCOUNTS);
  });

  test('asks while the key is being issued, and then about the key when the answer comes under the question', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    const issue = await holdRequests(page, { pathname: ISSUE });
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await arriveOnTheKeys(page);
    await sendIssue(keys);
    await expect.poll(issue.reached).toBe(1);

    await page.goBack();
    await expect(keys.issuingQuestion()).toBeVisible();
    await issue.release();

    await keys
      .leaveQuestion()
      .getByRole('button', { name: 'Back to the key' })
      .click();
    await expect(keys.createdKey()).toHaveValue('pk_test_key_0001');
    await expect(keys.createdKey()).toBeFocused();
    await expect(page).toHaveURL(`${KEYS}/new`);
  });

  test('takes its question back when the issue is refused under it: the form says why, and the next Back leaves for the list with no question', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    const model = createPublishableKeysBillingModel();
    model.publishableKeys.armProblem('createPublishableKey', {
      detail: 'The billing service is restarting',
      status: 503,
    });
    const issue = await holdRequests(page, { pathname: ISSUE });
    await installBillingAppMocks(page, model);
    await arriveOnTheKeys(page);
    await sendIssue(keys);
    await expect.poll(issue.reached).toBe(1);

    await page.goBack();
    await expect(keys.issuingQuestion()).toBeVisible();
    await issue.release();

    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page).toHaveURL(`${KEYS}/new`);
    await expect(keys.dialog().getByRole('alert')).toBeFocused();

    await page.goBack();

    await expectTheList(page, keys);
    await expectBackLeavesFor(page, ACCOUNTS);
  });

  test('keeps a person who waits for the key on the dialog, and leaves for the list, which shows the key issued, once they leave anyway', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    const writes = recordWrites(page, WRITES);
    const issue = await holdRequests(page, { pathname: ISSUE });
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await arriveOnTheKeys(page);
    await sendIssue(keys);
    await expect.poll(issue.reached).toBe(1);

    await page.goBack();
    await keys
      .issuingQuestion()
      .getByRole('button', { name: 'Wait for the key' })
      .click();

    await expect(keys.issuingQuestion()).toHaveCount(0);
    await expect(page).toHaveURL(`${KEYS}/new`);
    // The focus is not lost to the page behind the dialog.
    await expect(keys.labelField()).toBeFocused();

    await page.goBack();
    await keys
      .issuingQuestion()
      .getByRole('button', { name: 'Leave anyway' })
      .click();

    await expectTheList(page, keys);
    await issue.release();
    // The answer comes: the list shows the key by its last characters, and nothing opens.
    await expect(keys.row('Checkout')).toContainText('…0001');
    await expectTheList(page, keys);
    expect(writes).toHaveLength(1);
    await expectBackLeavesFor(page, ACCOUNTS);
  });

  test('pressed on the question that Escape asked, leaves one page back and no more once the person says so', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await arriveOnTheKeys(page);
    await sendIssue(keys);
    await expect(keys.createdKey()).toHaveValue('pk_test_key_0001');

    await page.keyboard.press('Escape');
    await expect(keys.leaveQuestion()).toBeVisible();
    await page.goBack();
    await keys
      .leaveQuestion()
      .getByRole('button', { name: 'Close without copying' })
      .click();

    await expectTheList(page, keys);
    await expectBackLeavesFor(page, ACCOUNTS);
  });

  test('leaves for the list with no question once the key was copied', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await arriveOnTheKeys(page);
    await sendIssue(keys);
    await keys.copyKey().click();
    await expectToast(page, 'Key copied');

    await page.goBack();

    await expectTheList(page, keys);
    await expectBackLeavesFor(page, ACCOUNTS);
  });

  test('that would leave the console, on a dialog opened by its address, gets the question of the browser', async ({
    page,
  }) => {
    const keys = new PublishableKeysDriver(page);
    await installBillingAppMocks(page, createPublishableKeysBillingModel());
    await page.goto(`${KEYS}/new`);
    await keys.fill({ label: 'Checkout' });
    await keys.createButton().click();
    await expect(keys.createdKey()).toHaveValue('pk_test_key_0001');

    // `page.goBack` rejects once the question is dismissed: the page is asked to go back itself.
    const asked = page.waitForEvent('dialog');
    await page.evaluate(() => window.history.back());
    const question = await asked;
    expect(question.type()).toBe('beforeunload');
    await question.dismiss();

    await expect(keys.createdKey()).toHaveValue('pk_test_key_0001');
    await expect(page).toHaveURL(`${KEYS}/new`);
  });
});
