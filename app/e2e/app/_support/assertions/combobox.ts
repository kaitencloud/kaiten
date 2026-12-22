import { expect, type Page } from '@playwright/test';

/** A text without its accents and its case, which the search of a combobox does not count. */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Waits until the open list of a combobox has narrowed to the options that hold `search`. */
export async function expectNarrowedTo(page: Page, search: string) {
  await expect
    .poll(async () =>
      (await page.getByRole('option').allTextContents()).filter(
        (label) => !plain(label).includes(plain(search)),
      ),
    )
    .toEqual([]);
}
