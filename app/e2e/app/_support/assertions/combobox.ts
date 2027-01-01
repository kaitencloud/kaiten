import { expect, type Page } from '@playwright/test';

/**
 * A text without what the search of a combobox ignores: accents, case, punctuation and whitespace.
 * Symbols such as `+` or `$` count in both.
 */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\p{Diacritic}\p{P}\s]/gu, '')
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
