import type { Page } from '@playwright/test';

/**
 * Shows more rows of a table at a time than the ten it opens with, for a spec that reads a row
 * the first page would leave out: the pager under the table holds the choice once there are more
 * rows than a page holds. `label` is the name of the select, in the language of the console.
 */
export async function showRowsPerPage(
  page: Page,
  size: 20 | 30 | 50,
  label = 'Rows per page',
) {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { exact: true, name: String(size) }).click();
}
