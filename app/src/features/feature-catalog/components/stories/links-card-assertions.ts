import { expect, within } from 'storybook/test';

/**
 * What a card of links owes a name that is too long for its column: the name wraps inside its
 * cell, taking more lines than a short one, instead of pushing the table wider than the card.
 * `shortName` is a name of the same card that fits on a line.
 */
export async function expectLongNameToWrap(
  canvasElement: HTMLElement,
  { longName, shortName }: { longName: RegExp; shortName: string },
) {
  const canvas = within(canvasElement);
  const card = canvasElement.querySelector<HTMLElement>('[data-slot="card"]');
  if (!card) {
    throw new Error('The card is not drawn.');
  }
  const long = (await canvas.findByText(longName)).closest('p');
  const short = canvas.getByText(shortName).closest('p');
  const cell = long?.closest('td');
  if (!long || !short || !cell) {
    throw new Error('The names are not drawn in the cells of a table.');
  }

  // The name takes several lines, and none of them leaves its cell.
  await expect(long.getBoundingClientRect().height).toBeGreaterThanOrEqual(
    short.getBoundingClientRect().height * 2,
  );
  await expect(long.scrollWidth).toBeLessThanOrEqual(long.clientWidth);
  await expect(long.getBoundingClientRect().right).toBeLessThanOrEqual(
    cell.getBoundingClientRect().right,
  );
  // The table is no wider than the card that holds it.
  await expect(
    within(card).getByRole('table').getBoundingClientRect().width,
  ).toBeLessThanOrEqual(card.getBoundingClientRect().width);
}
