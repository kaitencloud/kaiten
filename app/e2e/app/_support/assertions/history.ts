import {
  expect,
  type Locator,
  type Page,
  type Request,
  type Route,
} from '@playwright/test';
import { expectDialogClosed } from './toast';

// What a spec says about the browser's history when it checks how a dialog that has its own
// address is left. Such a dialog is left by going back to where it was opened from, so that the
// back button never opens a dialog that is done with. A dialog opened by its address alone, a
// link from outside or a typed address, has nothing of the console below it: it takes the place
// of its own entry with the page beneath it, and that page is then the only entry of the
// console. Whether an entry of the console is below the page is read where the router keeps it,
// in the state of the entry (`__TSR_index`, which its `canGoBack` reads); the rest is the browser's
// own back button.
//
// - `arriveFromAnotherPage` puts a spec on a page that has an entry of the console below it, and
//   proves that it does. A spec uses it before it opens a dialog from its control and leaves it,
//   whether by a Cancel, a key or a save: that is the setting in which the dialog's entry has a
//   page below it that the person is led back to. A `page.goto` has none, so a spec that opens
//   the dialog after one proves the other case, below.
// - `expectBackLeavesFor` proves that the browser's back button, pressed on the page the dialog
//   was left for, leaves it for the page before and opens no dialog. A spec uses it after the
//   dialog was left, by the person or by the answer of a write, as many times as there are pages
//   it wants to see the history hold once.
// - `expectOnlyEntry` proves that the page the dialog was left for is the only entry of the
//   console: the dialog's entry was replaced by the page, not kept below it, and the back button
//   leaves the console. A spec uses it as its last step, after a dialog that its first
//   `page.goto` opened was left and the address of the page was asserted: the dialog, still
//   open, is an only entry too.
// - `expectEntryBelow` is what `arriveFromAnotherPage` proves, for a spec that reaches the page
//   another way, by the tabs of a page for instance.
// - `followInAnotherTab` follows a link with ctrl (cmd on a Mac) held, which a browser answers with
//   a tab of its own; it proves that a tab asks for the address of the link and is answered, and
//   leaves that tab in the background. A spec uses it on a link of a dialog that takes the place
//   of the dialog's entry when it is followed plainly, and then proves that this tab kept the
//   dialog and its entry: the browser's back button, pressed as many times as the spec expects
//   entries, leads to the pages it was opened from.

/** The index of the current entry among the ones the console wrote: 0 for the first of them. */
const consoleIndex = (page: Page) =>
  page.evaluate(
    () =>
      (window.history.state as { __TSR_index?: number } | null)?.__TSR_index ??
      0,
  );

/**
 * The page has an entry of the console below it: it was reached from another page of the
 * console, by a link, and not by its address.
 */
export async function expectEntryBelow(page: Page) {
  await expect
    .poll(() => consoleIndex(page), {
      message: 'an entry of the console is below this page',
    })
    .toBeGreaterThan(0);
}

/**
 * Opens `elsewhere` by its address, then `follow`s a link of the console from it to the page the
 * spec goes on from, so that the page has an entry below it. `follow` is the click on a link, a
 * row, a tab or a breadcrumb of `elsewhere`, never a `page.goto`, and waits for what it led to.
 */
export async function arriveFromAnotherPage(
  page: Page,
  elsewhere: string,
  follow: () => Promise<unknown>,
) {
  await page.goto(elsewhere);
  await follow();
  await expectEntryBelow(page);
}

/**
 * The back button leaves this page for `address`, the page before it, and no dialog is open
 * there: the back button does not lead to the dialog that was left.
 */
export async function expectBackLeavesFor(page: Page, address: string) {
  await page.goBack();
  await expect(page).toHaveURL(address);
  await expectDialogClosed(page);
}

/**
 * The page that sent `request`, when Playwright has one to give: it has none for a tab that the
 * browser opened by itself and that it has not reported yet.
 */
function pageOf(request: Request): Page | undefined {
  try {
    return request.frame().page();
  } catch {
    return undefined;
  }
}

/**
 * Follows `link` with ctrl (cmd on a Mac) held, which a browser answers with a tab of its own, and
 * proves that a tab asks for the address of the link as its document, and is answered. The answer
 * is a blank document where the console would boot: a console that boots in a second tab sends
 * requests that the mocks of `page` do not declare, which the fixture of the spec reports. The
 * router's own link leaves such a click to the browser, so `page` stays where it is: a spec
 * asserts that the dialog and its entry are still there.
 *
 * The tab is known by the request for its document, not by the page that Playwright reports for
 * it. The browser opens the tab and loads it while Playwright is still attaching to it, and the
 * blank document is there at once: on a slow machine it is in place by the time Playwright is
 * attached, and the browser then never says that the tab went to the address. Playwright is left
 * with a tab that it never announces, or with one that it believes still on its empty document.
 * The request and its answer are reported every time. The tab is not closed, for the same reason:
 * there may be no page to close. It stays in the background, as it does for a person, until the
 * context of the test is closed.
 */
export async function followInAnotherTab(page: Page, link: Locator) {
  const href = await link.getAttribute('href');
  if (href === null) {
    throw new Error('the link has no address for a tab to open');
  }
  const address = new URL(href, page.url()).href;
  const isLink = (url: URL) => url.href === address;
  const blank = (route: Route) =>
    route.fulfill({
      body: '<!doctype html><title>Another tab</title>',
      contentType: 'text/html',
    });
  const isDocumentOfAnotherTab = (request: Request) =>
    request.isNavigationRequest() &&
    request.url() === address &&
    pageOf(request) !== page;
  await page.context().route(isLink, blank);

  // The answer, not the request: the blank document is given by then, and the route can go.
  await Promise.all([
    page
      .context()
      .waitForEvent('response', (response) =>
        isDocumentOfAnotherTab(response.request()),
      ),
    link.click({ modifiers: ['ControlOrMeta'] }),
  ]);
  await page.context().unroute(isLink, blank);
}

/**
 * This page is the only entry of the console: nothing of it is below, and the back button leaves
 * it for the blank page the spec started on. It leaves the console, so it is the last step of a
 * spec, the page is the first one the spec opened, and the spec has asserted where it is: a
 * dialog that was not left is an only entry as well.
 */
export async function expectOnlyEntry(page: Page) {
  await expect
    .poll(() => consoleIndex(page), {
      message: 'no entry of the console is below this page',
    })
    .toBe(0);
  await page.goBack();
  await expect(page).toHaveURL('about:blank');
}
