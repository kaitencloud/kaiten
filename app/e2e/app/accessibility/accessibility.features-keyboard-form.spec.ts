import { expect, recordWrites, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFormDriver } from '../_support/drivers/feature-form.driver';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { createFeatureCatalogModel } from '../feature-catalog/feature-catalog.scenarios';

// The whole form that creates a Feature is filled from the keyboard alone, one key at a time, each of
// which is asserted: where the focus goes with Tab and Shift+Tab, what Enter and Space do on a link,
// a button and a list of choices, and what Backspace takes back in the tags.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const WRITES = /^\/api\/features(\/.*)?$/;

// The instant the console is at: the year and the quarter a target starts from.
const TODAY = new Date('2026-08-15T10:00:00.000Z');

test.describe('the form that creates a Feature, from the keyboard alone', () => {
  test('is filled with Tab, Shift+Tab, Enter, Space and Backspace, one key at a time, and creates the Feature', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await page.clock.setFixedTime(TODAY);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();
    await features.createLink().focus();
    await page.keyboard.press('Enter');

    // The name has the focus as the dialog opens, and the slug follows what is typed in it.
    await form.expectDialogOpen('New Feature');
    await expect(form.nameField()).toBeFocused();
    await page.keyboard.type('Smart search');
    await page.keyboard.press('Tab');
    await expect(form.slugField()).toBeFocused();
    await expect(form.slugField()).toHaveValue('smart-search');
    await page.keyboard.press('Tab');
    await expect(form.descriptionField()).toBeFocused();
    await page.keyboard.type('Find anything fast.');

    // A list of choices opens with Space, the arrows move in it, Enter picks and gives the focus back.
    await page.keyboard.press('Tab');
    await expect(form.stageSelect()).toBeFocused();
    await expect(form.stageSelect()).toContainText('Planned');
    await page.keyboard.press('Space');
    await expect(
      page.getByRole('option', { exact: true, name: 'Planned' }),
    ).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(
      page.getByRole('option', { exact: true, name: 'Alpha' }),
    ).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(form.stageSelect()).toBeFocused();
    await expect(form.stageSelect()).toContainText('Alpha');

    // Enter adds a tag, a comma adds one, Backspace takes back what is typed and then the last tag.
    await page.keyboard.press('Tab');
    await expect(form.tagsInput()).toBeFocused();
    await page.keyboard.type('Beta');
    await page.keyboard.press('Enter');
    await expect.poll(() => form.chipTags()).toEqual(['beta']);
    await page.keyboard.type('search,');
    await expect.poll(() => form.chipTags()).toEqual(['beta', 'search']);
    await page.keyboard.type('x');
    await expect(form.tagsInput()).toHaveValue('x');
    await page.keyboard.press('Backspace');
    await expect(form.tagsInput()).toHaveValue('');
    await expect.poll(() => form.chipTags()).toEqual(['beta', 'search']);
    await page.keyboard.press('Backspace');
    await expect.poll(() => form.chipTags()).toEqual(['beta']);

    // Shift+Tab goes back without losing what was done, and Tab goes on to the target.
    await page.keyboard.press('Tab');
    await expect(form.targetStageSelect()).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(form.tagsInput()).toBeFocused();
    await expect.poll(() => form.chipTags()).toEqual(['beta']);
    await page.keyboard.press('Tab');
    await expect(form.targetStageSelect()).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('option', { exact: true, name: 'No target' }),
    ).toBeFocused();
    for (let key = 0; key < 4; key += 1) {
      await page.keyboard.press('ArrowDown');
    }
    await expect(
      page.getByRole('option', { exact: true, name: 'Generally available' }),
    ).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(form.targetStageSelect()).toContainText('Generally available');
    // Choosing a stage draws the fields of the period: Tab is pressed once they are there.
    await expect(form.targetStageSelect()).toBeFocused();
    await expect(form.unitSelect()).toBeVisible();

    // The period: the unit, the year, and the quarter of the year, in the order they are read.
    await page.keyboard.press('Tab');
    await expect(form.unitSelect()).toBeFocused();
    await expect(form.unitSelect()).toContainText('Quarter');
    await page.keyboard.press('Tab');
    await expect(form.yearField()).toBeFocused();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('2027');
    await page.keyboard.press('Tab');
    await expect(form.indexSelect('Quarter')).toBeFocused();
    await expect(form.indexSelect('Quarter')).toContainText('Q3');
    await page.keyboard.press('Enter');
    // The list opens on the quarter the field holds, and the arrow moves from there.
    await expect(
      page.getByRole('option', { exact: true, name: 'Q3' }),
    ).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(
      page.getByRole('option', { exact: true, name: 'Q2' }),
    ).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(form.indexSelect('Quarter')).toContainText('Q2');
    await expect(form.indexSelect('Quarter')).toBeFocused();

    // Cancel is next, then the button that creates, which Enter presses.
    await page.keyboard.press('Tab');
    await expect(
      form.dialog().getByRole('button', { name: 'Cancel' }),
    ).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(form.submitButton('Create Feature')).toBeFocused();
    await page.keyboard.press('Enter');

    await features.expectPageLoaded('Smart search');
    await expect(page).toHaveURL('/catalog/features/smart-search');
    expect(writes).toEqual([
      {
        body: {
          description: 'Find anything fast.',
          name: 'Smart search',
          slug: 'smart-search',
          stage: 'ALPHA',
          tags: ['beta'],
          target: { period: '2027-Q2', stage: 'GA' },
        },
        method: 'POST',
        pathname: '/api/features',
      },
    ]);
  });
});
