import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The page does not scroll sideways: what is wider than the screen (a table of
 * prices, the lines of an invoice) scrolls inside its own container, and the page
 * keeps the width of the screen.
 */
export async function expectNoHorizontalScroll(page: Page, width: number) {
  const scrollWidth = await page.evaluate(
    () => document.scrollingElement?.scrollWidth ?? 0,
  );

  expect(scrollWidth).toBeLessThanOrEqual(width);
}

/**
 * A table too wide for the screen scrolls inside the container it is in: the
 * container clips it and scrolls on the horizontal axis, so that the page
 * itself does not.
 */
export async function expectScrollsInside(table: Locator) {
  const container = table.locator(
    'xpath=ancestor::*[@data-slot="table-container"][1]',
  );

  await expect(container).toHaveCSS('overflow-x', 'auto');
  const { clientWidth, scrollWidth } = await container.evaluate((node) => ({
    clientWidth: node.clientWidth,
    scrollWidth: node.scrollWidth,
  }));
  expect(scrollWidth).toBeGreaterThan(clientWidth);
}

/**
 * A table that fits the container it is in: nothing of it is past the container's
 * edge, so no column is cut off and there is nothing to scroll sideways. It is the
 * opposite of `expectScrollsInside`, for a screen that has the room for its columns.
 */
export async function expectFitsItsContainer(table: Locator) {
  const container = table.locator(
    'xpath=ancestor::*[@data-slot="table-container"][1]',
  );
  const { clientWidth, scrollWidth } = await container.evaluate((node) => ({
    clientWidth: node.clientWidth,
    scrollWidth: node.scrollWidth,
  }));

  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

/**
 * No word of what the element holds is broken over two lines: a name or a slug too long for its
 * column wraps between its words, at a space or a hyphen, and not in the middle of one.
 */
export async function expectWordsWhole(element: Locator) {
  const broken = await element.evaluate((root) => {
    const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const words: string[] = [];
    let node = texts.nextNode();

    while (node) {
      for (const word of node.textContent?.matchAll(/[^\s-]+/g) ?? []) {
        const range = document.createRange();
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        if (range.getClientRects().length > 1) {
          words.push(word[0]);
        }
      }
      node = texts.nextNode();
    }

    return words;
  });

  expect(broken).toEqual([]);
}

/**
 * What a container holds is wholly inside it, on the horizontal axis: a row of
 * buttons that is wider than the card it is in is cut off by the card, or spills
 * out of it, and the page does not scroll to say so.
 */
export async function expectInside(container: Locator, item: Locator) {
  const [outer, inner] = await Promise.all([
    container.boundingBox(),
    item.boundingBox(),
  ]);

  expect(outer).not.toBeNull();
  expect(inner).not.toBeNull();
  expect(inner?.x).toBeGreaterThanOrEqual(outer?.x ?? 0);
  expect((inner?.x ?? 0) + (inner?.width ?? 0)).toBeLessThanOrEqual(
    (outer?.x ?? 0) + (outer?.width ?? 0),
  );
}

/**
 * What the element holds fits its width. A word with no place to break runs past the side of
 * the element that holds it while the box of that element keeps its own width, which
 * `expectInside` reads: this reads the content.
 */
export async function expectHoldsItsText(element: Locator) {
  const { clientWidth, scrollWidth } = await element.evaluate((node) => ({
    clientWidth: node.clientWidth,
    scrollWidth: node.scrollWidth,
  }));

  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

/**
 * The region the element scrolls in does not scroll sideways. A page whose body scrolls in a
 * region of its own keeps the document at the width of the screen whatever that body holds, so
 * `expectNoHorizontalScroll` says nothing of it.
 */
export async function expectRegionNotWider(element: Locator) {
  const { clientWidth, scrollWidth } = await element.evaluate((node) => {
    let region = node.parentElement;
    while (
      region &&
      !['auto', 'scroll'].includes(getComputedStyle(region).overflowY)
    ) {
      region = region.parentElement;
    }

    return {
      clientWidth: region?.clientWidth ?? 0,
      scrollWidth: region?.scrollWidth ?? Number.POSITIVE_INFINITY,
    };
  });

  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

/**
 * A control is wholly on the screen: neither of its sides is past the edge of the
 * page, where the page would cut it off with nothing to scroll to reach it.
 */
export async function expectOnScreen(page: Page, control: Locator) {
  const box = await control.boundingBox();
  const width = page.viewportSize()?.width ?? 0;

  expect(box).not.toBeNull();
  expect(box?.x).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
}

/**
 * A control is where a thumb can press it: wholly across the width of the screen, and in
 * view after a scroll.
 */
export async function expectReachable(page: Page, control: Locator) {
  await control.scrollIntoViewIfNeeded();
  // The scroll that brings it in view may still be under way: its place is read once it is whole.
  await expect(control).toBeInViewport({ ratio: 1 });
  await expectOnScreen(page, control);
}

/**
 * The names appear once each in the scope, top to bottom in the order given: each
 * one is below the one before it. For a list whose order is the point, such as the
 * targeting rules of a flag, which are evaluated from the first to the last.
 */
export async function expectInVerticalOrder(scope: Locator, names: string[]) {
  await expect
    .poll(async () => {
      const tops: number[] = [];

      for (const name of names) {
        const matches = scope.getByText(name, { exact: true });
        const box =
          (await matches.count()) === 1 ? await matches.boundingBox() : null;
        tops.push(box?.y ?? Number.NaN);
      }

      return tops.every((top, index) => index === 0 || top > tops[index - 1]);
    })
    .toBe(true);
}
