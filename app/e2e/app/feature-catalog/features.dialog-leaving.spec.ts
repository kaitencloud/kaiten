import type { Page } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import {
  delayRequests,
  pressTwiceInOneFrame,
} from '../_support/assertions/requests';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFormDriver } from '../_support/drivers/feature-form.driver';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { createFeatureCatalogModel } from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// How a person leaves the dialog that creates a Feature (a Feature is changed in place on its
// page, with no dialog). A dialog that has its own
// address is left by going back to where it was opened from, so that the back button never opens
// a dialog that is done with and the page it leads to is in the history once. A dialog opened by
// its address alone has nothing below it: it takes the place of its own entry with the page drawn
// beneath it. A creation takes the place of its entry with the page of the Feature created. A
// write that is on its way when the back button is pressed leaves the person where they went, and
// a dialog that is left twice before the browser has gone back is left once.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const WRITES = /^\/api\/features(\/.*)?$/;

const LIST = '/catalog/features';
// The page the list is reached from, so that the list has something below it.
const ELSEWHERE = FEATURES.gaWithRelease;

const pageOf = ({ slug }: { slug: string }) => `/catalog/features/${slug}`;

/** The list, reached by the breadcrumb from the page of another Feature: that page is below it. */
async function openListFromAnotherPage(
  page: Page,
  features: FeatureCatalogDriver,
) {
  await features.gotoFeature(ELSEWHERE.slug, ELSEWHERE.name);
  await page
    .getByRole('navigation', { name: 'breadcrumb' })
    .getByRole('link', { name: 'Features' })
    .click();
  await features.expectListLoaded();
}

type Way = 'Cancel' | 'Escape';

/** Closes the open dialog, by its Cancel button or by the Escape key, and waits for it to be gone. */
async function close(page: Page, form: FeatureFormDriver, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else {
    await form.dialog().getByRole('button', { name: 'Cancel' }).click();
  }
  await form.expectDialogClosed();
}

/** Nothing is below the page in the history: the back button leaves the console, and shows none of it. */
async function expectOnlyEntry(page: Page) {
  await page.goBack();
  await expect(page).toHaveURL('about:blank');
}

test.describe('the dialog that creates a Feature, opened from the list', () => {
  for (const way of ['Cancel', 'Escape'] as const) {
    test(`is left with ${way} for the list, and the back button leaves the list for the page before it`, async ({
      page,
    }) => {
      const features = new FeatureCatalogDriver(page);
      const form = new FeatureFormDriver(page);
      await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
      await openListFromAnotherPage(page, features);
      await form.openCreateDialog();

      await close(page, form, way);

      await expect(page).toHaveURL(LIST);
      await features.expectListLoaded();
      await page.goBack();
      await expect(page).toHaveURL(pageOf(ELSEWHERE));
      await features.expectPageLoaded(ELSEWHERE.name);
    });
  }

  test('is left by a save for the page of the Feature created, and the back button shows the list, with no dialog', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await openListFromAnotherPage(page, features);
    await form.openCreateDialog();
    await form.nameField().fill('Smart search');

    await form.submitButton('Create Feature').click();

    await expect(page).toHaveURL(pageOf({ slug: 'smart-search' }));
    await features.expectPageLoaded('Smart search');
    await expectToast(page, 'Feature created successfully');
    await page.goBack();
    await expect(page).toHaveURL(LIST);
    await features.expectListLoaded();
    await form.expectDialogClosed();
    await expect(features.row('Smart search')).toBeVisible();
    // The list is in the history once: the next step back is the page it was reached from.
    await page.goBack();
    await expect(page).toHaveURL(pageOf(ELSEWHERE));
  });
});

test.describe('a dialog opened by its address', () => {
  test('that creates a Feature is left with Cancel for the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(LIST);
    await features.expectListLoaded();
    await expectOnlyEntry(page);
  });

  test('that creates a Feature is left by a save for the page of the Feature created, which is then the only entry of the console', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();
    await form.nameField().fill('Smart search');

    await form.submitButton('Create Feature').click();

    await expectToast(page, 'Feature created successfully');
    await expect(page).toHaveURL(pageOf({ slug: 'smart-search' }));
    await features.expectPageLoaded('Smart search');
    await form.expectDialogClosed();
    await expectOnlyEntry(page);
  });
});

test.describe('a dialog that is left twice before the browser has gone back', () => {
  test('that creates a Feature is left once by a Cancel pressed twice in one task: the page before the list is still one step back', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await openListFromAnotherPage(page, features);
    await form.openCreateDialog();

    await pressTwiceInOneFrame(
      form.dialog().getByRole('button', { name: 'Cancel' }),
    );

    await form.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await features.expectListLoaded();
    await page.goBack();
    await expect(page).toHaveURL(pageOf(ELSEWHERE));
    await features.expectPageLoaded(ELSEWHERE.name);
  });
});

test.describe('a creation that is on its way', () => {
  test('cannot be called off by Cancel, Escape or the cross, and leads to the page of the Feature created when the answer comes', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await delayRequests(page, { ms: 800, pathname: /^\/api\/features$/ });
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();
    await form.nameField().fill('Smart search');

    await form.submitButton('Create Feature').click();
    // Escape and the cross come at once, before the API has answered.
    await page.keyboard.press('Escape');
    await expect(
      form.dialog().getByRole('button', { name: 'Cancel' }),
    ).toBeDisabled();
    await form.dialog().getByRole('button', { name: 'Close' }).click();
    await expect(form.dialog()).toBeVisible();
    await expect(page).toHaveURL('/catalog/features/new');

    // Nobody called it off: the answer leads where a creation leads, once.
    await features.expectPageLoaded('Smart search');
    await expect(page).toHaveURL(pageOf({ slug: 'smart-search' }));
    await expectToast(page, 'Feature created successfully');
    expect(writes).toHaveLength(1);
  });

  test('leaves the person on the list when the back button is pressed before the answer, which still tells them: a toast, and the Feature in the list', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    // Long enough for the back button to be pressed and its page drawn before the answer.
    await delayRequests(page, { ms: 1500, pathname: /^\/api\/features$/ });
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();
    await form.openCreateDialog();
    await form.nameField().fill('Smart search');
    await form.submitButton('Create Feature').click();

    await page.goBack();

    await form.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await expect(features.createLink()).toBeVisible();
    // The answer comes: nothing takes the person to the page of the Feature.
    await expectToast(page, 'Feature created successfully');
    await expect(features.row('Smart search')).toBeVisible();
    await expect(page).toHaveURL(LIST);
    await form.expectDialogClosed();
    expect(writes).toHaveLength(1);
  });
});
