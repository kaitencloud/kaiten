import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import { expectFocusTrapped } from '../_support/assertions/focus';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFormDriver } from '../_support/drivers/feature-form.driver';
import { FeatureLifecycleDriver } from '../_support/drivers/feature-lifecycle.driver';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { createEmptyFeatureCatalogModel } from '../feature-catalog/feature-catalog.scenarios';
import { FEATURES } from '../feature-catalog/feature-catalog.world';

// Each dialog of a Feature holds the focus while it is open, closes on Escape and on Cancel, and gives
// the focus back to the control that opened it, whether that is on the page of the Feature or in a row
// of the list. The edit of a row opens over the page of the Feature and goes back to the list when it
// closes, where the icon that opened it is drawn. The dialog of a change of stage keeps its result on
// Escape, and gives the focus back on Done.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const SSO = FEATURES.targetPostponedTwice;
const SCHEDULED = FEATURES.noDescriptionNoTag;
const SAVED_VIEWS = FEATURES.neverLeftPlannedWithTarget;
const DARK_MODE = FEATURES.backToPlanned;

/** The drivers of the screens a dialog is opened from and found in. */
type Drivers = {
  features: FeatureCatalogDriver;
  form: FeatureFormDriver;
  lifecycle: FeatureLifecycleDriver;
};

const driversOf = (page: Page): Drivers => ({
  features: new FeatureCatalogDriver(page),
  form: new FeatureFormDriver(page),
  lifecycle: new FeatureLifecycleDriver(page),
});

type Opening = {
  /** What the dialog is opened by, found again each time: the page draws it again. */
  control: (drivers: Drivers) => Locator;
  dialog: (drivers: Drivers) => Locator;
  /** The key that presses the control: Enter follows a link, and Space presses a button. */
  key: 'Enter' | 'Space';
  name: string;
};

const cancel = (dialog: Locator) =>
  dialog.getByRole('button', { name: 'Cancel' });

/**
 * Opens the dialog with a click and holds the focus in it, closes it with Escape, opens it again
 * with the keyboard and closes it with Cancel: the focus is back on the control each time.
 */
async function expectFocusKept(
  page: Page,
  drivers: Drivers,
  { control, dialog, key }: Opening,
) {
  await control(drivers).click();
  await expect(dialog(drivers)).toBeVisible();
  await expectFocusTrapped(page, dialog(drivers));
  await page.keyboard.press('Escape');
  await expect(dialog(drivers)).toHaveCount(0);
  await expect(control(drivers)).toBeFocused();

  await control(drivers).focus();
  await page.keyboard.press(key);
  await expect(dialog(drivers)).toBeVisible();
  await cancel(dialog(drivers)).click();
  await expect(dialog(drivers)).toHaveCount(0);
  await expect(control(drivers)).toBeFocused();
}

const FROM_THE_PAGE: Array<
  Opening & { feature: { name: string; slug: string } }
> = [
  {
    control: ({ features }) => features.editLink(),
    dialog: ({ form }) => form.dialog(),
    feature: SSO,
    key: 'Enter',
    name: 'Edit',
  },
  {
    control: ({ lifecycle }) => lifecycle.changeStageButton(),
    dialog: ({ lifecycle }) => lifecycle.stageDialog(),
    feature: SSO,
    key: 'Space',
    name: 'Change stage',
  },
  {
    // A Feature that left Planned is archived, which is the same dialog with Archived chosen.
    control: ({ lifecycle }) => lifecycle.archiveButton(),
    dialog: ({ lifecycle }) => lifecycle.stageDialog(),
    feature: SSO,
    key: 'Space',
    name: 'Archive',
  },
  {
    // A Feature that never left Planned is deleted, after a confirmation.
    control: ({ lifecycle }) => lifecycle.deleteButton(),
    dialog: ({ lifecycle }) => lifecycle.deleteDialog(),
    feature: SCHEDULED,
    key: 'Space',
    name: 'Delete',
  },
];

const FROM_THE_LIST: Opening[] = [
  {
    control: ({ features }) => features.createLink(),
    dialog: ({ form }) => form.dialog(),
    key: 'Enter',
    name: 'Create Feature',
  },
  {
    control: ({ features }) => features.rowEditLink(SAVED_VIEWS.name),
    dialog: ({ form }) => form.dialog(),
    key: 'Enter',
    name: 'the Edit of a row',
  },
  {
    control: ({ lifecycle }) => lifecycle.rowChangeStageButton(DARK_MODE.name),
    dialog: ({ lifecycle }) => lifecycle.stageDialog(),
    key: 'Space',
    name: 'the Change stage of a row',
  },
  {
    control: ({ lifecycle }) => lifecycle.rowDeleteButton(SAVED_VIEWS.name),
    dialog: ({ lifecycle }) => lifecycle.deleteDialog(),
    key: 'Space',
    name: 'the Delete of a row',
  },
];

test.describe('the dialogs opened from the page of a Feature', () => {
  for (const opening of FROM_THE_PAGE) {
    test(`the dialog that ${opening.name} opens holds the focus, closes on Escape and on Cancel, and gives the focus back to ${opening.name}`, async ({
      page,
    }) => {
      const drivers = driversOf(page);
      await installFeatureCatalogWorld(page);
      await drivers.features.gotoFeature(
        opening.feature.slug,
        opening.feature.name,
      );

      await expectFocusKept(page, drivers, opening);
    });
  }
});

test.describe('the dialogs opened from the list of Features', () => {
  for (const opening of FROM_THE_LIST) {
    test(`the dialog that ${opening.name} opens holds the focus, closes on Escape and on Cancel, and gives the focus back to ${opening.name}`, async ({
      page,
    }) => {
      const drivers = driversOf(page);
      await installFeatureCatalogWorld(page);
      await drivers.features.gotoList();
      await expect(drivers.features.rows().first()).toBeVisible();

      await expectFocusKept(page, drivers, opening);
    });
  }

  test('the creation of the empty state holds the focus in its dialog, which Escape and Cancel close, and gives it back to the link that opened it', async ({
    page,
  }) => {
    const drivers = driversOf(page);
    await installFeatureCatalogAppMocks(page, createEmptyFeatureCatalogModel());
    await drivers.features.gotoList();
    await expect(drivers.features.empty()).toBeVisible();

    await expectFocusKept(page, drivers, {
      control: ({ features }) =>
        features.empty().getByRole('link', { name: 'Create Feature' }),
      dialog: ({ form }) => form.dialog(),
      key: 'Enter',
      name: 'Create Feature',
    });
  });
});

test.describe('the result of a change of stage that raised a warning', () => {
  test('keeps the focus in its dialog and stays on Escape, and Done gives the focus back to the button of the page that opened it', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(DARK_MODE.slug, DARK_MODE.name);

    await lifecycle.changeStageButton().click();
    await lifecycle.moveTo('Generally available');

    await expect(lifecycle.stageWarnings()).toBeVisible();
    await expectFocusTrapped(page, lifecycle.stageDialog());
    // The warning is shown nowhere else: Escape does not take it away, and Done does.
    await page.keyboard.press('Escape');
    await expect(lifecycle.stageWarnings()).toBeVisible();
    await lifecycle.doneButton().click();
    await lifecycle.expectStageDialogClosed();
    await expect(lifecycle.changeStageButton()).toBeFocused();
  });

  test('does the same from a row of the list, whose button takes the focus back', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogWorld(page);
    await features.gotoList();
    await expect(features.rows().first()).toBeVisible();

    await lifecycle.rowChangeStageButton(SAVED_VIEWS.name).click();
    await lifecycle.moveTo('Generally available');

    await expect(lifecycle.stageWarnings()).toBeVisible();
    await expectFocusTrapped(page, lifecycle.stageDialog());
    await page.keyboard.press('Escape');
    await expect(lifecycle.stageWarnings()).toBeVisible();
    await lifecycle.doneButton().click();
    await lifecycle.expectStageDialogClosed();
    await expect(
      lifecycle.rowChangeStageButton(SAVED_VIEWS.name),
    ).toBeFocused();
  });
});
