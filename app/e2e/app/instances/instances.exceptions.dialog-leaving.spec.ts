import type { Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
  followInAnotherTab,
} from '../_support/assertions/history';
import {
  delayRequests,
  holdRequests,
  pressTwiceInOneFrame,
  recordWrites,
} from '../_support/assertions/requests';
import { InstanceDetailDriver } from '../_support/drivers/instance-detail.driver';
import { signInWithScopes } from '../_support/session-scopes';
import { BILLED_NOW } from '../billing/billed-instances';
import { createVouchersBillingModel } from '../vouchers/vouchers.scenarios';
import {
  EXCEPTIONS_TAB as TAB,
  exceptionRow,
  installExceptionsWorld,
} from './exceptions-world';

// How a person leaves the two dialogs of the entitlement exceptions of an instance: the one that
// creates an exception and the one that ends it. Each is a route of its own over the Entitlements
// tab, left by going back to where it was opened from, so that the back button never opens a
// dialog that is done with and the tab is in the history once. A dialog opened by its address
// alone has nothing of the console below it: it takes the place of its own entry with the tab.
// The dialog that creates asks before it is left by Escape, a press outside or its cross, whatever
// was typed, and not by its Cancel button; once the answer is given it is left as any other. When
// the API finds another exception over the same period, that dialog links to the one that ends it:
// the link takes the place of its entry, so that the second dialog is left for the tab. A write
// that is on its way when the back button is pressed leaves the person where they went, and a
// dialog that is left twice before the browser has gone back is left once.

const INITECH = '/customers/instances/initech-prod';
const CREATE = `${TAB}/exceptions/new`;
const REVOKE = `${TAB}/exceptions/exception-sso/revoke`;
const BILLING = `${INITECH}/billing`;
const WRITES =
  /^\/api\/instances\/initech-prod\/entitlement-exceptions(\/.*)?$/;
const REASON = 'SSO evaluation';

type Way = 'Cancel' | 'Close' | 'Escape';

/** The Entitlements tab, reached from the Overview of the instance: the Overview is below it. */
async function arriveOnTheTab(page: Page, from = INITECH) {
  const detail = new InstanceDetailDriver(page);

  await arriveFromAnotherPage(page, from, async () => {
    await detail.openTab('Entitlements & Usage');
    await expect(page).toHaveURL(TAB);
  });
  await expect(
    page.getByText('Entitlement exceptions', { exact: true }),
  ).toBeVisible();
}

const dialog = (page: Page) => page.getByRole('dialog');

/** What is asked when the creation dialog is left by Escape, a press outside or its cross. */
const discardQuestion = (page: Page) =>
  page.getByRole('alertdialog', { name: 'Discard your changes?' });

/** Closes the open dialog, by its Cancel button, its cross or the Escape key. */
async function close(page: Page, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else if (way === 'Close') {
    await dialog(page)
      .getByRole('button', { exact: true, name: 'Close' })
      .click();
  } else {
    await dialog(page)
      .getByRole('button', { exact: true, name: 'Cancel' })
      .click();
  }
}

/** Fills the creation dialog and sends it. */
async function createException(page: Page) {
  const form = dialog(page);

  await expect(
    form.getByRole('combobox', { exact: true, name: 'Entitlement' }),
  ).toBeVisible();
  await form
    .getByRole('combobox', { exact: true, name: 'Entitlement' })
    .click();
  await page.getByRole('option', { exact: true, name: 'SSO' }).click();
  await form.getByLabel('Reason', { exact: true }).fill(REASON);
  await form
    .getByRole('button', { exact: true, name: 'Create exception' })
    .click();
}

/** The link of a row of the tab that opens the dialog that ends its exception. */
const endLink = (page: Page) =>
  page.getByRole('link', { exact: true, name: 'End exception' });

/** The button of the dialog that ends the exception. */
const endButton = (page: Page) =>
  dialog(page).getByRole('button', { exact: true, name: 'End exception' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(BILLED_NOW));
  await signInWithScopes(page, [
    'read:instances',
    'write:instances',
    'read:customers',
    'read:licenses',
    'read:entitlements',
    'read:billing',
  ]);
});

test.describe('the dialog that creates an exception, opened from the Entitlements tab', () => {
  test.beforeEach(async ({ page }) => {
    await installExceptionsWorld(page);
  });

  test('is left with Cancel for the tab, with no question, and the back button leaves the tab for the page before it', async ({
    page,
  }) => {
    await arriveOnTheTab(page);
    await page.getByRole('link', { name: 'Create an exception' }).click();
    await expect(dialog(page)).toBeVisible();
    await expect(page).toHaveURL(CREATE);

    await close(page, 'Cancel');

    await expect(discardQuestion(page)).toHaveCount(0);
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expectBackLeavesFor(page, INITECH);
    await new InstanceDetailDriver(page).expectLoaded('Initech Production');
  });

  for (const way of ['Escape', 'Close'] as const) {
    test(`asks before it is left with ${way}, and is left for the tab once the changes are discarded`, async ({
      page,
    }) => {
      await arriveOnTheTab(page);
      await page.getByRole('link', { name: 'Create an exception' }).click();
      await expect(dialog(page)).toBeVisible();
      await dialog(page).getByLabel('Reason', { exact: true }).fill(REASON);

      await close(page, way);

      await expect(discardQuestion(page)).toBeVisible();
      await expect(page).toHaveURL(CREATE);
      // Keeping the changes keeps the dialog, and the next attempt to leave it asks the question too.
      await discardQuestion(page)
        .getByRole('button', { exact: true, name: 'Cancel' })
        .click();
      await expect(discardQuestion(page)).toHaveCount(0);
      await expect(
        dialog(page).getByLabel('Reason', { exact: true }),
      ).toHaveValue(REASON);
      await expect(page).toHaveURL(CREATE);
      await close(page, way);
      await discardQuestion(page)
        .getByRole('button', { exact: true, name: 'Discard' })
        .click();

      await expect(dialog(page)).toHaveCount(0);
      await expect(page).toHaveURL(TAB);
      await expectBackLeavesFor(page, INITECH);
      await new InstanceDetailDriver(page).expectLoaded('Initech Production');
    });
  }

  test('is left by a save for the tab, which lists the exception, and the back button leaves the tab for the page before it', async ({
    page,
  }) => {
    await arriveOnTheTab(page);
    await page.getByRole('link', { name: 'Create an exception' }).click();

    await createException(page);

    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expect(page.getByText(REASON, { exact: true })).toBeVisible();
    await expectBackLeavesFor(page, INITECH);
    await new InstanceDetailDriver(page).expectLoaded('Initech Production');
  });

  test('is left once by a Cancel pressed twice in one task: the page before the tab is still one step back', async ({
    page,
  }) => {
    await arriveOnTheTab(page);
    await page.getByRole('link', { name: 'Create an exception' }).click();
    await expect(dialog(page)).toBeVisible();

    await pressTwiceInOneFrame(
      dialog(page).getByRole('button', { exact: true, name: 'Cancel' }),
    );

    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expectBackLeavesFor(page, INITECH);
    await new InstanceDetailDriver(page).expectLoaded('Initech Production');
  });
});

test.describe('the dialog that creates an exception, opened by its address', () => {
  test.beforeEach(async ({ page }) => {
    await installExceptionsWorld(page);
  });

  test('is left with Cancel for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    await page.goto(CREATE);
    await expect(dialog(page)).toBeVisible();

    await close(page, 'Cancel');

    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expect(
      page.getByText('Entitlement exceptions', { exact: true }),
    ).toBeVisible();
    await expectOnlyEntry(page);
  });

  test('asks before it is left with Escape, and is left for the tab, which is then the only entry of the console, once the changes are discarded', async ({
    page,
  }) => {
    await page.goto(CREATE);
    await expect(dialog(page)).toBeVisible();

    await close(page, 'Escape');

    await expect(discardQuestion(page)).toBeVisible();
    await expect(page).toHaveURL(CREATE);
    await discardQuestion(page)
      .getByRole('button', { exact: true, name: 'Discard' })
      .click();

    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expectOnlyEntry(page);
  });

  test('is left by a save for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    await page.goto(CREATE);

    await createException(page);

    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expect(page.getByText(REASON, { exact: true })).toBeVisible();
    await expectOnlyEntry(page);
  });
});

// Addresses that the router matches as the route's own, and that the route does not write: the
// dialog is left, and what it writes is sent once.
const ODD_ADDRESSES = [
  {
    how: 'in other capitals',
    address: '/Customers/Instances/initech-prod/Entitlements/Exceptions/New',
  },
  { how: 'with two slashes at the end', address: `${CREATE}//` },
] as const;

for (const { address, how } of ODD_ADDRESSES) {
  test.describe(`the dialog that creates an exception, opened by an address typed ${how}, which the router matches as well`, () => {
    test.beforeEach(async ({ page }) => {
      await installExceptionsWorld(page);
    });

    test('is left with Cancel for the tab, which is then the only entry of the console', async ({
      page,
    }) => {
      await page.goto(address);
      await expect(dialog(page)).toBeVisible();

      await close(page, 'Cancel');

      await expect(dialog(page)).toHaveCount(0);
      await expect(page).toHaveURL(TAB);
      await expectOnlyEntry(page);
    });

    test('is left by a save for the tab, which is sent once and is then the only entry of the console', async ({
      page,
    }) => {
      const writes = recordWrites(page, WRITES);
      await page.goto(address);

      await createException(page);

      await expect(dialog(page)).toHaveCount(0);
      await expect(page).toHaveURL(TAB);
      await expect(page.getByText(REASON, { exact: true })).toBeVisible();
      expect(writes).toHaveLength(1);
      await expectOnlyEntry(page);
    });
  });
}

test.describe('the dialog that ends an exception, opened from the Entitlements tab', () => {
  test.beforeEach(async ({ page }) => {
    await installExceptionsWorld(page, [exceptionRow()]);
  });

  for (const way of ['Cancel', 'Close', 'Escape'] as const) {
    test(`is left with ${way} for the tab, and the back button leaves the tab for the page before it`, async ({
      page,
    }) => {
      await arriveOnTheTab(page);
      await endLink(page).click();
      await expect(endButton(page)).toBeEnabled();
      await expect(page).toHaveURL(REVOKE);

      await close(page, way);

      await expect(dialog(page)).toHaveCount(0);
      await expect(page).toHaveURL(TAB);
      await expectBackLeavesFor(page, INITECH);
      await new InstanceDetailDriver(page).expectLoaded('Initech Production');
    });
  }

  test('is left by a double click on its button for the tab, which shows the exception ended, and the back button leaves the tab for the page before it', async ({
    page,
  }) => {
    const writes = recordWrites(page, WRITES);
    // The answer is held until both clicks are in: the second one reaches the dialog, whatever the
    // speed of the mock.
    const end = await holdRequests(page, { pathname: WRITES });
    await arriveOnTheTab(page);
    await endLink(page).click();
    await expect(endButton(page)).toBeEnabled();

    await endButton(page).dblclick();
    await expect.poll(end.reached).toBe(1);
    await expect(dialog(page)).toBeVisible();
    await end.release();

    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expect(page.getByText('Ended', { exact: true }).last()).toBeVisible();
    expect(writes).toHaveLength(1);
    // The next back leaves the tab for the page before it; the dialog's entry stays
    // above, as after a back.
    await expectBackLeavesFor(page, INITECH);
    await new InstanceDetailDriver(page).expectLoaded('Initech Production');
  });

  test('is left once by a Cancel pressed twice in one task: the page before the tab is still one step back', async ({
    page,
  }) => {
    await arriveOnTheTab(page);
    await endLink(page).click();
    await expect(endButton(page)).toBeEnabled();

    await pressTwiceInOneFrame(
      dialog(page).getByRole('button', { exact: true, name: 'Cancel' }),
    );

    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expectBackLeavesFor(page, INITECH);
    await new InstanceDetailDriver(page).expectLoaded('Initech Production');
  });
});

test.describe('the dialog that ends an exception, opened by its address', () => {
  test.beforeEach(async ({ page }) => {
    await installExceptionsWorld(page, [exceptionRow()]);
  });

  test('is left with Cancel for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    await page.goto(REVOKE);
    await expect(endButton(page)).toBeEnabled();

    await close(page, 'Cancel');

    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expectOnlyEntry(page);
  });

  test('is left by a double click on its button for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const writes = recordWrites(page, WRITES);
    // The answer is held until both clicks are in: the second one reaches the dialog, whatever the
    // speed of the mock.
    const end = await holdRequests(page, { pathname: WRITES });
    await page.goto(REVOKE);
    await expect(endButton(page)).toBeEnabled();

    await endButton(page).dblclick();
    await expect.poll(end.reached).toBe(1);
    await expect(dialog(page)).toBeVisible();
    await end.release();

    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expect(page.getByText('Ended', { exact: true }).last()).toBeVisible();
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });

  test('is left with Cancel for the tab when its address is typed in other capitals, which is then the only entry of the console', async ({
    page,
  }) => {
    await page.goto(
      '/Customers/Instances/initech-prod/Entitlements/Exceptions/exception-sso/Revoke//',
    );
    await expect(endButton(page)).toBeEnabled();

    await close(page, 'Cancel');

    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expectOnlyEntry(page);
  });
});

test.describe('the link of the creation dialog to the exception that overlaps', () => {
  test.beforeEach(async ({ page }) => {
    await installExceptionsWorld(page, [exceptionRow()]);
  });

  const reviewLink = (page: Page) =>
    page.getByRole('link', { name: 'Review the existing exception' });

  test('takes the place of the creation dialog’s entry with the dialog that ends the other exception, which is left for the tab by one back', async ({
    page,
  }) => {
    await arriveOnTheTab(page);
    await page.getByRole('link', { name: 'Create an exception' }).click();
    await createException(page);
    await expect(reviewLink(page)).toBeVisible();
    // The API refused: the dialog stays on its address.
    await expect(page).toHaveURL(CREATE);

    await reviewLink(page).click();

    await expect(endButton(page)).toBeEnabled();
    await expect(page).toHaveURL(REVOKE);
    await close(page, 'Cancel');

    // The tab, and not the creation dialog it was handed over from, which is in no entry.
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expectBackLeavesFor(page, INITECH);
    await new InstanceDetailDriver(page).expectLoaded('Initech Production');
  });

  test('takes the place of the creation dialog’s entry with the dialog that ends the other exception, which an end leaves for the tab', async ({
    page,
  }) => {
    await arriveOnTheTab(page);
    await page.getByRole('link', { name: 'Create an exception' }).click();
    await createException(page);
    await reviewLink(page).click();
    await expect(endButton(page)).toBeEnabled();

    await endButton(page).click();

    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expect(page.getByText('Ended', { exact: true }).last()).toBeVisible();
    await expectBackLeavesFor(page, INITECH);
    await new InstanceDetailDriver(page).expectLoaded('Initech Production');
  });

  test('takes the place of the creation dialog’s only entry when it was opened by its address, and the other dialog is left for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    await page.goto(CREATE);
    await createException(page);

    await reviewLink(page).click();

    await expect(endButton(page)).toBeEnabled();
    await expect(page).toHaveURL(REVOKE);
    await close(page, 'Cancel');

    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expectOnlyEntry(page);
  });

  test('stays on the creation dialog when its link is followed with ctrl held, which opens a tab, and keeps its entry', async ({
    page,
  }) => {
    await arriveOnTheTab(page);
    await page.getByRole('link', { name: 'Create an exception' }).click();
    await createException(page);
    await expect(reviewLink(page)).toBeVisible();

    await followInAnotherTab(page, reviewLink(page));

    await expect(reviewLink(page)).toBeVisible();
    await expect(page).toHaveURL(CREATE);
    // The entries are where they were: the tab and the page before it are one and two steps back.
    await expectBackLeavesFor(page, TAB);
    await expectBackLeavesFor(page, INITECH);
    await new InstanceDetailDriver(page).expectLoaded('Initech Production');
  });
});

test.describe('a write of the exceptions that is on its way', () => {
  test('leaves the person on the tab when the back button is pressed before the answer to a creation, which still lists the exception', async ({
    page,
  }) => {
    const writes = recordWrites(page, WRITES);
    // Long enough for the back button to be pressed and its page drawn before the answer.
    await delayRequests(page, {
      ms: 1500,
      pathname: /^\/api\/instances\/initech-prod\/entitlement-exceptions$/,
    });
    await installExceptionsWorld(page);
    await arriveOnTheTab(page);
    await page.getByRole('link', { name: 'Create an exception' }).click();
    await createException(page);

    await page.goBack();

    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    // The answer comes: the tab lists the exception, and the person is still on it.
    await expect(page.getByText(REASON, { exact: true })).toBeVisible();
    await expect(page).toHaveURL(TAB);
    await expect(dialog(page)).toHaveCount(0);
    expect(writes).toHaveLength(1);
    await expectBackLeavesFor(page, INITECH);
  });

  test('leaves the person on the tab when the back button is pressed before the answer to an end, which still shows the exception ended', async ({
    page,
  }) => {
    const writes = recordWrites(page, WRITES);
    await delayRequests(page, {
      methods: ['DELETE', 'POST'],
      ms: 1500,
      pathname: /^\/api\/instances\/initech-prod\/entitlement-exceptions\/.+$/,
    });
    await installExceptionsWorld(page, [exceptionRow()]);
    await arriveOnTheTab(page);
    await endLink(page).click();
    await expect(endButton(page)).toBeEnabled();
    await endButton(page).click();

    await page.goBack();

    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expect(page.getByText('Ended', { exact: true }).last()).toBeVisible();
    await expect(page).toHaveURL(TAB);
    expect(writes).toHaveLength(1);
    await expectBackLeavesFor(page, INITECH);
  });

  test('leaves the person on the page they went back to when the answer comes while that page is still loading: nothing more', async ({
    page,
  }) => {
    const writes = recordWrites(page, WRITES);
    await installExceptionsWorld(
      page,
      [exceptionRow()],
      createVouchersBillingModel(),
    );
    // The page the person goes back to is the Billing tab, that the Entitlements tab was reached from.
    await arriveFromAnotherPage(page, BILLING, async () => {
      await new InstanceDetailDriver(page).openTab('Entitlements & Usage');
      await expect(page).toHaveURL(TAB);
    });
    await endLink(page).click();
    await expect(endButton(page)).toBeEnabled();
    // The document is reloaded, so that it has read nothing of the Billing tab: going back to it
    // waits for the API.
    const end = await holdRequests(page, {
      methods: ['DELETE', 'POST'],
      pathname: /^\/api\/instances\/initech-prod\/entitlement-exceptions\/.+$/,
    });
    const billing = await holdRequests(page, {
      methods: ['GET'],
      pathname: /^\/api\/instances\/initech-prod\/billing$/,
    });
    await page.reload();
    await expect(endButton(page)).toBeEnabled();
    await endButton(page).click();
    await expect.poll(end.reached).toBe(1);

    // Two pages back: the Billing tab, which waits for the API.
    await page.evaluate(() => window.history.go(-2));
    await expect.poll(billing.reached).toBeGreaterThan(0);

    // The answer comes while that tab loads: nothing takes the person anywhere else.
    await end.release();
    await expect.poll(() => writes.length).toBe(1);
    await expect(page).toHaveURL(BILLING);
    await billing.release();
    await expect(page.getByRole('tab', { name: 'Billing' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(BILLING);
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });

  test('leaves the person on the page they went back to when the answer to a creation comes while that page is still loading: nothing more', async ({
    page,
  }) => {
    const writes = recordWrites(page, WRITES);
    await installExceptionsWorld(page, [], createVouchersBillingModel());
    // The page the person goes back to is the Billing tab, that the Entitlements tab was reached from.
    await arriveFromAnotherPage(page, BILLING, async () => {
      await new InstanceDetailDriver(page).openTab('Entitlements & Usage');
      await expect(page).toHaveURL(TAB);
    });
    await page.getByRole('link', { name: 'Create an exception' }).click();
    await expect(dialog(page)).toBeVisible();
    // The document is reloaded, so that it has read nothing of the Billing tab: going back to it
    // waits for the API.
    const create = await holdRequests(page, {
      methods: ['POST'],
      pathname: /^\/api\/instances\/initech-prod\/entitlement-exceptions$/,
    });
    const billing = await holdRequests(page, {
      methods: ['GET'],
      pathname: /^\/api\/instances\/initech-prod\/billing$/,
    });
    await page.reload();
    await createException(page);
    await expect.poll(create.reached).toBe(1);

    // Two pages back: the Billing tab, which waits for the API.
    await page.evaluate(() => window.history.go(-2));
    await expect.poll(billing.reached).toBeGreaterThan(0);

    // The answer comes while that tab loads: nothing takes the person anywhere else.
    await create.release();
    await expect.poll(() => writes.length).toBe(1);
    await expect(page).toHaveURL(BILLING);
    await billing.release();
    await expect(page.getByRole('tab', { name: 'Billing' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(BILLING);
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });
});
