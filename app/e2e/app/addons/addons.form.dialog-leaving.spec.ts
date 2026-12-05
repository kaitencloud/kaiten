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
import { AddonDetailDriver } from '../_support/drivers/addon-detail.driver';
import { AddonFormDriver } from '../_support/drivers/addon-form.driver';
import { AddonFreezeDriver } from '../_support/drivers/addon-freeze.driver';
import { AddonGrantsDriver } from '../_support/drivers/addon-grants.driver';
import { AddonsListDriver } from '../_support/drivers/addons-list.driver';
import { createAddonsBillingModel } from './addons.scenarios';
import { installAddonsWorld } from './install-addons-world';

// How a person leaves the dialog an add-on version is made or changed in. Both are left by going
// back to where they were opened from, so that the back button never opens a dialog that is done
// with and the page it leads to is in the history once. A dialog opened by its address alone has
// nothing below it: it takes the place of its own entry with the page drawn beneath it.
//
// The dialog that makes a version (`/catalog/addons/new`, with `?family=` for the next version of
// a family) is opened from the list, from the row of a family, from the page of a version that
// takes no more change, and from the dialog that says a version is held by a billed instance. A
// creation takes the place of its entry with the page of the version it made. The dialog that
// changes a version is the `mode=configure` search parameter of its page, over whichever tab the
// person is on.
//
// A change whose answer comes after the person went back to a page without the dialog leaves them
// there, and the spec shows where they are. It cannot show that the close then navigates nowhere:
// a navigation to the page they are on leaves the same address and the same entries. That is
// proved in `src/routes/catalog/-configure-dialogs.test.tsx`, with an answer that comes while the
// page they went back to loads, where the history is the test's.

const WRITES = /^\/api\/(addons|addon-families)(\/[^/]+(\/[^/]+)?)?$/;

const LIST = '/catalog/addons';
const TOKENS = `${LIST}/extra-tokens-v1`;
const SEATS = `${LIST}/extra-seats-v1`;
const WITHDRAWN = `${LIST}/priority-support-v1`;

type Way = 'Cancel' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Escape'];

/** The catalogue, reached by the breadcrumb from the page of a version: that page is below it. */
async function arriveOnTheList(page: Page) {
  const detail = new AddonDetailDriver(page);

  await arriveFromAnotherPage(page, TOKENS, () => detail.backToList());
  await new AddonsListDriver(page).expectLoaded();
}

/** The page of a version, reached by its row in the catalogue: the catalogue is below it. */
async function arriveOnTheVersion(page: Page) {
  const list = new AddonsListDriver(page);

  await arriveFromAnotherPage(page, LIST, async () => {
    await list.expandFamily('Extra tokens');
    await list.openVersion('Extra tokens', '2026');
  });
  await new AddonDetailDriver(page).expectLoaded('Extra tokens');
}

/** Closes the open dialog, by its Cancel button or the Escape key, and waits for it to be gone. */
async function close(page: Page, form: AddonFormDriver, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else {
    await form.cancelButton().click();
  }
  await form.expectClosed();
}

test.describe('the dialog that makes an add-on, opened from the catalogue', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the catalogue, and the back button leaves it for the page before`, async ({
      page,
    }) => {
      const form = new AddonFormDriver(page);
      const list = new AddonsListDriver(page);
      await installAddonsWorld(page);
      await arriveOnTheList(page);
      await list.newAddon().click();
      await form.expectOpen('New add-on');
      await expect(page).toHaveURL(`${LIST}/new`);

      await close(page, form, way);

      await expect(page).toHaveURL(LIST);
      await list.expectLoaded();
      await expectBackLeavesFor(page, TOKENS);
      await new AddonDetailDriver(page).expectLoaded('Extra tokens');
    });
  }

  test('is left by a save for the page of the version it made, and the back button shows the catalogue, with no dialog', async ({
    page,
  }) => {
    const detail = new AddonDetailDriver(page);
    const form = new AddonFormDriver(page);
    const list = new AddonsListDriver(page);
    await installAddonsWorld(page);
    await arriveOnTheList(page);
    await list.newAddon().click();
    await form.fill({ name: 'Extra projects' });

    await form.submit();

    await expectToast(page, 'Add-on created');
    await expect(page).toHaveURL(`${LIST}/extra-projects`);
    await detail.expectLoaded('Extra projects');
    await expectBackLeavesFor(page, LIST);
    await list.expectLoaded();
    // The catalogue is in the history once: the next step back is the page it was reached from.
    await expectBackLeavesFor(page, TOKENS);
    await detail.expectLoaded('Extra tokens');
  });

  test('is left with Cancel after something was typed, for the catalogue, and the entries come back with Undo, whose dialog is left for the catalogue, which the history holds once', async ({
    page,
  }) => {
    const form = new AddonFormDriver(page);
    const list = new AddonsListDriver(page);
    await installAddonsWorld(page);
    await arriveOnTheList(page);
    await list.newAddon().click();
    await form.fill({ name: 'Extra projects' });

    await form.cancelButton().click();

    await form.expectClosed();
    await expect(page).toHaveURL(LIST);
    await expectToast(page, 'Entries discarded');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await form.expectOpen('New add-on');
    await expect(form.nameField()).toHaveValue('Extra projects');
    await expect(page).toHaveURL(`${LIST}/new`);

    // Undo opens the dialog over the catalogue as a link does: the next Cancel goes back to the
    // catalogue, which is in the history once, and the page before it is the one it was reached from.
    await form.cancelButton().click();

    await form.expectClosed();
    await expect(page).toHaveURL(LIST);
    await expectBackLeavesFor(page, TOKENS);
  });
});

test.describe('the dialog that makes the next version of a family', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the catalogue when it was opened from the row of the family`, async ({
      page,
    }) => {
      const form = new AddonFormDriver(page);
      const list = new AddonsListDriver(page);
      await installAddonsWorld(page);
      await arriveOnTheList(page);
      await list.expandFamily('Extra seats');
      await list.startNewVersion('Extra seats');
      await form.expectOpen('New version of Extra seats');
      await expect(page).toHaveURL(`${LIST}/new?family=extra-seats`);

      await close(page, form, way);

      await expect(page).toHaveURL(LIST);
      await list.expectLoaded();
      await expectBackLeavesFor(page, TOKENS);
    });
  }

  test('is left with Cancel for the page of the version it was opened from, and the back button leaves that page for the one before', async ({
    page,
  }) => {
    const detail = new AddonDetailDriver(page);
    const form = new AddonFormDriver(page);
    await installAddonsWorld(page);
    // The prices tab of a version that was withdrawn offers its next version.
    await arriveFromAnotherPage(page, WITHDRAWN, () =>
      detail.tab('Prices').click(),
    );
    await expect(page).toHaveURL(`${WITHDRAWN}/prices`);
    await page.getByRole('link', { name: 'New Version' }).click();
    await form.expectOpen('New version of Priority support');
    await expect(page).toHaveURL(`${LIST}/new?family=priority-support`);

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(`${WITHDRAWN}/prices`);
    await detail.expectLoaded('Priority support');
    await expectBackLeavesFor(page, WITHDRAWN);
  });

  test('is left with Cancel for the tab of the version whose dialog led to it, which the dialog does not come back to', async ({
    page,
  }) => {
    const detail = new AddonDetailDriver(page);
    const form = new AddonFormDriver(page);
    const freeze = new AddonFreezeDriver(page);
    const grants = new AddonGrantsDriver(page);
    await installAddonsWorld(page);
    // The seats of 2026 are held by a billed instance: a grant it is given is refused, and the
    // dialog of the refusal leads to the next version.
    await arriveFromAnotherPage(page, SEATS, () =>
      detail.tab('Entitlements').click(),
    );
    await grants.addLink().click();
    await grants.chooseEntitlement('Storage');
    await grants.valueField().fill('50');
    await grants.submitButton().click();
    await freeze.createNewVersion().click();
    await form.expectOpen('New version of Extra seats');
    await expect(page).toHaveURL(`${LIST}/new?family=extra-seats`);

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(`${SEATS}/entitlements`);
    await expect(grants.card()).toBeVisible();
    await expect(freeze.dialog()).toHaveCount(0);
    // The refusal left the grant dialog like a close, so the tab is in the history once, and the
    // Overview it was reached from is below it.
    await expectBackLeavesFor(page, SEATS);
  });

  test('is left with Cancel for the catalogue, without the family, when its address was opened directly, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new AddonFormDriver(page);
    await installAddonsWorld(page);
    await page.goto(`${LIST}/new?family=extra-seats`);
    await form.expectOpen('New version of Extra seats');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(LIST);
    await new AddonsListDriver(page).expectLoaded();
    await expectOnlyEntry(page);
  });

  test('is left by a save for the page of the version it made, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new AddonFormDriver(page);
    await installAddonsWorld(page);
    await page.goto(`${LIST}/new?family=extra-seats`);
    await form.expectOpen('New version of Extra seats');
    await form.fill({ versionName: '2028' });

    await form.submit();

    await expectToast(page, 'Add-on created');
    await expect(page).toHaveURL(`${LIST}/extra-seats-v3`);
    await new AddonDetailDriver(page).expectLoaded('Extra seats');
    await form.expectClosed();
    await expectOnlyEntry(page);
  });
});

test.describe('the dialog that makes an add-on, opened by its address', () => {
  test('is left with Cancel for the catalogue, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new AddonFormDriver(page);
    await installAddonsWorld(page);
    await page.goto(`${LIST}/new`);
    await form.expectOpen('New add-on');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(LIST);
    await new AddonsListDriver(page).expectLoaded();
    await expectOnlyEntry(page);
  });

  test('is left by a save for the page of the version it made, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new AddonFormDriver(page);
    await installAddonsWorld(page);
    await page.goto(`${LIST}/new`);
    await form.fill({ name: 'Extra projects' });

    await form.submit();

    await expectToast(page, 'Add-on created');
    await expect(page).toHaveURL(`${LIST}/extra-projects`);
    await new AddonDetailDriver(page).expectLoaded('Extra projects');
    await form.expectClosed();
    await expectOnlyEntry(page);
  });

  // Addresses that the router matches as the route's own, and that the route does not write.
  for (const [how, address] of [
    ['in other capitals', '/Catalog/Addons/New'],
    ['with two slashes at the end', '/catalog/addons/new//'],
  ] as const) {
    test(`typed ${how}, which the router matches as well, is left with Cancel for the catalogue, and by a save once`, async ({
      page,
    }) => {
      const form = new AddonFormDriver(page);
      const writes = recordWrites(page, WRITES);
      await installAddonsWorld(page);
      await page.goto(address);
      await form.expectOpen('New add-on');

      await close(page, form, 'Cancel');

      await expect(page).toHaveURL(LIST);
      await new AddonsListDriver(page).expectLoaded();
      await expectOnlyEntry(page);

      await page.goto(address);
      await form.fill({ name: 'Extra projects' });
      await form.submit();

      await expectToast(page, 'Add-on created');
      await expect(page).toHaveURL(`${LIST}/extra-projects`);
      await form.expectClosed();
      expect(writes).toHaveLength(1);
    });
  }
});

test.describe('the dialog that changes an add-on version, opened from its page', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the page it was opened from, and the back button leaves that page for the catalogue`, async ({
      page,
    }) => {
      const detail = new AddonDetailDriver(page);
      const form = new AddonFormDriver(page);
      await installAddonsWorld(page);
      await arriveOnTheVersion(page);
      await detail.editLink().click();
      await form.expectOpen('Edit add-on');
      await expect(page).toHaveURL(`${TOKENS}?mode=configure`);

      await close(page, form, way);

      await expect(page).toHaveURL(TOKENS);
      await detail.expectLoaded('Extra tokens');
      await expectBackLeavesFor(page, LIST);
      await new AddonsListDriver(page).expectLoaded();
    });
  }

  test('is left by a save for the page, which shows what was saved, and the back button leaves that page for the catalogue', async ({
    page,
  }) => {
    const detail = new AddonDetailDriver(page);
    const form = new AddonFormDriver(page);
    await installAddonsWorld(page);
    await arriveOnTheVersion(page);
    await detail.editLink().click();
    await form.expectOpen('Edit add-on');
    await form.descriptionField().fill('Twenty thousand more tokens a unit');

    await form.submit();

    await expectToast(page, 'Add-on updated');
    await form.expectClosed();
    await expect(page).toHaveURL(TOKENS);
    await expect(detail.field('Description')).toContainText(
      'Twenty thousand more tokens a unit',
    );
    await expectBackLeavesFor(page, LIST);
  });
});

test.describe('the dialog that changes an add-on version, opened by its address', () => {
  test('is left with Cancel for the page of the version, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new AddonFormDriver(page);
    await installAddonsWorld(page);
    await page.goto(`${TOKENS}?mode=configure`);
    await form.expectOpen('Edit add-on');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(TOKENS);
    await new AddonDetailDriver(page).expectLoaded('Extra tokens');
    await expectOnlyEntry(page);
  });

  test('is left by a save for the page of the version, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new AddonFormDriver(page);
    await installAddonsWorld(page);
    await page.goto(`${TOKENS}?mode=configure`);
    await form.expectOpen('Edit add-on');
    await form.descriptionField().fill('Twenty thousand more tokens a unit');

    await form.submit();

    await expectToast(page, 'Add-on updated');
    await expect(page).toHaveURL(TOKENS);
    await new AddonDetailDriver(page).expectLoaded('Extra tokens');
    await form.expectClosed();
    await expectOnlyEntry(page);
  });

  test('over a tab of the page is left for that tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new AddonFormDriver(page);
    await installAddonsWorld(page);
    await page.goto(`${TOKENS}/prices?mode=configure`);
    await form.expectOpen('Edit add-on');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(`${TOKENS}/prices`);
    await new AddonDetailDriver(page).expectLoaded('Extra tokens');
    await expectOnlyEntry(page);
  });

  test('keeps the other parameters of the address when it is left, for a page that is then the only entry of the console', async ({
    page,
  }) => {
    const form = new AddonFormDriver(page);
    await installAddonsWorld(page);
    await page.goto(`${TOKENS}?mode=configure&ref=mail`);
    await form.expectOpen('Edit add-on');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(`${TOKENS}?ref=mail`);
    await new AddonDetailDriver(page).expectLoaded('Extra tokens');
    await expectOnlyEntry(page);
  });
});

test.describe('a dialog that is left twice before the browser has gone back', () => {
  test('that makes an add-on is left once by a Cancel pressed twice in one task: the page before the catalogue is still one step back', async ({
    page,
  }) => {
    const form = new AddonFormDriver(page);
    const list = new AddonsListDriver(page);
    await installAddonsWorld(page);
    await arriveOnTheList(page);
    await list.newAddon().click();
    await form.expectOpen('New add-on');

    await pressTwiceInOneFrame(form.cancelButton());

    await form.expectClosed();
    await expect(page).toHaveURL(LIST);
    await list.expectLoaded();
    await expectBackLeavesFor(page, TOKENS);
    await new AddonDetailDriver(page).expectLoaded('Extra tokens');
  });

  test('that changes a version is left once by a Cancel pressed twice in one task: the catalogue is still one step back', async ({
    page,
  }) => {
    const detail = new AddonDetailDriver(page);
    const form = new AddonFormDriver(page);
    await installAddonsWorld(page);
    await arriveOnTheVersion(page);
    await detail.editLink().click();
    await form.expectOpen('Edit add-on');

    await pressTwiceInOneFrame(form.cancelButton());

    await form.expectClosed();
    await expect(page).toHaveURL(TOKENS);
    await detail.expectLoaded('Extra tokens');
    await expectBackLeavesFor(page, LIST);
    await new AddonsListDriver(page).expectLoaded();
  });
});

test.describe('a creation that is on its way', () => {
  test('leaves the person on the catalogue when the back button is pressed before the answer, which still tells them: a toast, and the version in the catalogue', async ({
    page,
  }) => {
    const form = new AddonFormDriver(page);
    const list = new AddonsListDriver(page);
    const writes = recordWrites(page, WRITES);
    // Long enough for the back button to be pressed and its page drawn before the answer.
    await delayRequests(page, { ms: 1500, pathname: /^\/api\/addons$/ });
    await installAddonsWorld(page);
    await arriveOnTheList(page);
    await list.newAddon().click();
    await form.fill({ name: 'Extra projects' });
    await form.submit();

    await page.goBack();

    await form.expectClosed();
    await expect(page).toHaveURL(LIST);
    await list.expectLoaded();
    // The answer comes: nothing takes the person to the page of the version.
    await expectToast(page, 'Add-on created');
    await expect(list.family('Extra projects')).toBeVisible();
    await expect(page).toHaveURL(LIST);
    await form.expectClosed();
    expect(writes).toHaveLength(1);
  });

  test('leaves the person on the page they went back to when the answer comes while that page is still loading: a toast, and nothing more', async ({
    page,
  }) => {
    const detail = new AddonDetailDriver(page);
    const form = new AddonFormDriver(page);
    const list = new AddonsListDriver(page);
    const writes = recordWrites(page, WRITES);
    await installAddonsWorld(page);
    await arriveOnTheList(page);
    await list.newAddon().click();
    // The document is reloaded, so that it has read nothing of the page of the version: going back
    // to it waits for the API.
    const creation = await holdRequests(page, { pathname: /^\/api\/addons$/ });
    const versionPage = await holdRequests(page, {
      methods: ['GET'],
      pathname: /^\/api\/addons\/extra-tokens-v1$/,
    });
    await page.reload();
    await form.expectOpen('New add-on');
    await form.fill({ name: 'Extra projects' });
    await form.submit();
    await expect.poll(creation.reached).toBe(1);

    // Two pages back: the page that the catalogue was reached from, which waits for the API.
    await page.evaluate(() => window.history.go(-2));
    await expect.poll(versionPage.reached).toBeGreaterThan(0);

    // The answer comes while that page loads: nothing takes the person to the version made.
    await creation.release();
    await expectToast(page, 'Add-on created');
    await expect(page).toHaveURL(TOKENS);
    await versionPage.release();
    await detail.expectLoaded('Extra tokens');
    await form.expectClosed();
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });
});

test.describe('a change that is on its way', () => {
  test('leaves the person on the catalogue they went back to when the answer comes after the back button, which still tells them: a toast', async ({
    page,
  }) => {
    const detail = new AddonDetailDriver(page);
    const form = new AddonFormDriver(page);
    const list = new AddonsListDriver(page);
    const writes = recordWrites(page, WRITES);
    await delayRequests(page, {
      methods: ['PUT'],
      ms: 1500,
      pathname: /^\/api\/addons\/[^/]+$/,
    });
    await installAddonsWorld(page, createAddonsBillingModel());
    await arriveOnTheVersion(page);
    await detail.editLink().click();
    await form.expectOpen('Edit add-on');
    await form.descriptionField().fill('Twenty thousand more tokens a unit');
    await form.submit();

    // Two pages back: the catalogue, before the answer.
    await page.evaluate(() => window.history.go(-2));

    await form.expectClosed();
    await expect(page).toHaveURL(LIST);
    await list.expectLoaded();
    await expectToast(page, 'Add-on updated');
    await expect(page).toHaveURL(LIST);
    await form.expectClosed();
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });
});

test.describe('a dialog that is left while the page the person went back to is still loading', () => {
  test('does nothing: the dialog is still drawn over that page, and the person stays where the back button led', async ({
    page,
  }) => {
    const detail = new AddonDetailDriver(page);
    const form = new AddonFormDriver(page);
    const list = new AddonsListDriver(page);
    await installAddonsWorld(page);
    // The page the dialog is left for has an entry below it: a close that was let through would go
    // back once more.
    await arriveFromAnotherPage(page, TOKENS, () => detail.backToList());
    await list.expandFamily('Extra seats');
    await list.openVersion('Extra seats', '2026');
    await detail.expectLoaded('Extra seats');
    await detail.editLink().click();
    // The document is reloaded, so that it has read nothing of the catalogue: going back to it
    // waits for the API.
    const families = await holdRequests(page, {
      methods: ['GET'],
      pathname: /^\/api\/addon-families$/,
    });
    await page.reload();
    await form.expectOpen('Edit add-on');

    // Two pages back: the catalogue, which waits for the API while the dialog is still drawn.
    await page.evaluate(() => window.history.go(-2));
    await expect.poll(families.reached).toBeGreaterThan(0);
    await expect(form.dialog()).toBeVisible();
    await form.cancelButton().click();

    await expect(page).toHaveURL(LIST);
    await families.release();
    await list.expectLoaded();
    await form.expectClosed();
    await expect(page).toHaveURL(LIST);
    await expectBackLeavesFor(page, TOKENS);
  });
});
