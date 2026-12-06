import { expect, type Page } from '@playwright/test';

/** The widest sheet of the console, the usage history: `sm:max-w-5xl`, which is 64 rem. */
const WIDEST_SHEET_WIDTH = 1024;

/** Where the press lands: 8 px from the left edge of the page and 300 px from its top. */
const OVERLAY_POINT = { x: 8, y: 300 };

/**
 * A press outside a sheet, on the overlay that dims the page beside it. The overlay is
 * `aria-hidden` and has no role to find it by, so the press is made at a point that the sheet
 * leaves to it. A sheet stands on the right and the overlay covers the whole page, so any height
 * does and the left edge is the overlay's wherever the sheet is narrower than the page: on the
 * desktop viewport the specs run in (1280 px wide) the widest sheet, 1024 px, leaves it 256 px.
 *
 * One point serves every sheet, so the call is held to the widest: on a viewport of 1032 px or
 * less it fails and says why, though a narrower sheet would still leave the point to the overlay.
 */
export async function pressOutsideSheet(page: Page) {
  const width = page.viewportSize()?.width ?? 0;

  expect(
    width,
    'the viewport leaves the left edge of the page to the overlay, beside the widest sheet',
  ).toBeGreaterThan(WIDEST_SHEET_WIDTH + OVERLAY_POINT.x);
  await page.mouse.click(OVERLAY_POINT.x, OVERLAY_POINT.y);
}
