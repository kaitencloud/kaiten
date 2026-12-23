import type { Page } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
} from '../_support/assertions/history';
import {
  holdRequests,
  pressTwiceInOneFrame,
} from '../_support/assertions/requests';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureEntitlementLinksDriver } from '../_support/drivers/feature-entitlement-links.driver';
import { FeatureFlagLinksDriver } from '../_support/drivers/feature-flag-links.driver';
import { FeatureReleaseLinksDriver } from '../_support/drivers/feature-release-links.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { LINKED_FEATURES } from './feature-catalog.links-world';
import { createFeatureLinksCatalogModel } from './feature-catalog.scenarios';

// How a person leaves the three dialogs that link a Feature, to a flag, to an entitlement and to a
// Release. Each is a route over the page of the Feature, left by going back to where it was opened
// from, so that the back button never opens a dialog that is done with and the page is in the
// history once. A dialog opened by its address alone takes the place of its own entry with the
// page. The page stays where it was behind the dialog, its scroll included.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const LIST = '/catalog/features';
const WRITES =
  /^\/api\/features\/[^/]+\/(feature-flags|entitlements|releases)\//;

const DIALOGS = [
  {
    driver: (page: Page) => new FeatureFlagLinksDriver(page),
    feature: LINKED_FEATURES.endedLinks,
    name: 'links a flag',
    async choose(page: Page) {
      await new FeatureFlagLinksDriver(page).chooseFlag('csv', /CSV columns/);
    },
    linked: 'CSV columns',
  },
  {
    driver: (page: Page) => new FeatureEntitlementLinksDriver(page),
    feature: LINKED_FEATURES.entitlementsOnly,
    name: 'links an entitlement',
    async choose(page: Page) {
      await new FeatureEntitlementLinksDriver(page).chooseEntitlement(
        'import',
        /Import rows/,
      );
    },
    linked: 'Import rows',
  },
  {
    driver: (page: Page) => new FeatureReleaseLinksDriver(page),
    feature: LINKED_FEATURES.endedLinks,
    name: 'links a Release',
    async choose(page: Page) {
      await new FeatureReleaseLinksDriver(page).chooseRelease('v1.5.0-rc1');
    },
    linked: 'v1.5.0-rc1',
  },
];

type Way = 'Cancel' | 'Escape' | 'the cross';

const pageOf = ({ slug }: { slug: string }) => `/catalog/features/${slug}`;

async function install(page: Page) {
  await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
}

/** The page of the Feature, reached from the list by the Feature's link: the list is below it. */
async function arriveOnTheFeature(
  page: Page,
  feature: { name: string; slug: string },
) {
  const features = new FeatureCatalogDriver(page);

  await arriveFromAnotherPage(page, LIST, () => features.open(feature.name));
  await features.expectPageLoaded(feature.name);
}

for (const dialog of DIALOGS) {
  const { feature } = dialog;
  const FEATURE_PAGE = pageOf(feature);

  test.describe(`the dialog that ${dialog.name}, opened from the page of the Feature`, () => {
    for (const way of ['Cancel', 'Escape', 'the cross'] as const) {
      test(`is left with ${way} for the page, and the back button leaves the page for the list`, async ({
        page,
      }) => {
        const links = dialog.driver(page);
        await install(page);
        await arriveOnTheFeature(page, feature);

        await links.openLinkDialog();
        await expect(page).toHaveURL(links.linkDialogPath(feature.slug));
        await leave(page, way);

        await expect(links.linkDialog()).toHaveCount(0);
        await expect(page).toHaveURL(FEATURE_PAGE);
        // The focus goes back to what opened the dialog.
        await expect(links.linkButton()).toBeFocused();
        await expectBackLeavesFor(page, LIST);
      });
    }

    test('is left by a save for the page, which shows the new link, and the back button leaves the page for the list', async ({
      page,
    }) => {
      const links = dialog.driver(page);
      await install(page);
      await arriveOnTheFeature(page, feature);
      await links.openLinkDialog();
      await dialog.choose(page);

      await links.submitLinkButton().click();

      await expectToast(page, `Linked to ${dialog.linked}`);
      await expect(links.linkDialog()).toHaveCount(0);
      await expect(page).toHaveURL(FEATURE_PAGE);
      await expect(links.row(dialog.linked)).toBeVisible();
      await expectBackLeavesFor(page, LIST);
    });

    test('is closed by the back button, which keeps the person on the page', async ({
      page,
    }) => {
      const links = dialog.driver(page);
      await install(page);
      await arriveOnTheFeature(page, feature);
      await links.openLinkDialog();

      await page.goBack();

      await expect(page).toHaveURL(FEATURE_PAGE);
      await expect(links.linkDialog()).toHaveCount(0);
      await expect(links.card()).toBeVisible();
    });

    test('opens over the page where it was, scrolled to the card, and leaves it there', async ({
      page,
    }) => {
      const links = dialog.driver(page);
      // A window the page does not fit in, so that there is a position to lose.
      await page.setViewportSize({ height: 500, width: 1280 });
      await install(page);
      await arriveOnTheFeature(page, feature);
      await links.linkButton().scrollIntoViewIfNeeded();
      const top = () =>
        links.card().evaluate((card) => card.getBoundingClientRect().top);
      const before = await top();

      await links.openLinkDialog();
      expect(await top()).toBe(before);
      await leave(page, 'Cancel');

      await expect(links.linkDialog()).toHaveCount(0);
      expect(await top()).toBe(before);
    });

    test('cannot be called off while its write is out, and the back button leaves the person on the page when the answer comes', async ({
      page,
    }) => {
      const links = dialog.driver(page);
      const writes = recordWrites(page, WRITES);
      const held = await holdRequests(page, { pathname: WRITES });
      await install(page);
      await arriveOnTheFeature(page, feature);
      await links.openLinkDialog();
      await dialog.choose(page);
      await links.submitLinkButton().click();
      await expect.poll(() => held.reached()).toBe(1);

      await page.keyboard.press('Escape');
      await expect(
        links.linkDialog().getByRole('button', { name: 'Cancel' }),
      ).toBeDisabled();
      await expect(links.linkDialog()).toBeVisible();

      await page.goBack();
      await expect(page).toHaveURL(FEATURE_PAGE);
      await expect(links.linkDialog()).toHaveCount(0);
      await held.release();

      // The answer tells them, and takes them nowhere.
      await expectToast(page, `Linked to ${dialog.linked}`);
      await expect(links.row(dialog.linked)).toBeVisible();
      await expect(page).toHaveURL(FEATURE_PAGE);
      expect(writes).toHaveLength(1);
      await expectBackLeavesFor(page, LIST);
    });
  });

  test.describe(`the dialog that ${dialog.name}, opened by its address`, () => {
    test('is left with Cancel for the page of the Feature, which is then the only entry of the console', async ({
      page,
    }) => {
      const links = dialog.driver(page);
      await install(page);
      await page.goto(links.linkDialogPath(feature.slug));
      await expect(links.linkDialog()).toBeVisible();

      await leave(page, 'Cancel');

      await expect(page).toHaveURL(FEATURE_PAGE);
      await expect(links.card()).toBeVisible();
      await expectOnlyEntry(page);
    });

    test('is left by a save for the page of the Feature, which is then the only entry of the console', async ({
      page,
    }) => {
      const links = dialog.driver(page);
      await install(page);
      await page.goto(links.linkDialogPath(feature.slug));
      await dialog.choose(page);

      await links.submitLinkButton().click();

      await expectToast(page, `Linked to ${dialog.linked}`);
      await expect(page).toHaveURL(FEATURE_PAGE);
      await expect(links.row(dialog.linked)).toBeVisible();
      await expectOnlyEntry(page);
    });

    test('keeps the search of the address for the page it is left for', async ({
      page,
    }) => {
      const links = dialog.driver(page);
      await install(page);
      await page.goto(`${links.linkDialogPath(feature.slug)}?from=mail`);
      await expect(links.linkDialog()).toBeVisible();

      await leave(page, 'Cancel');

      await expect(page).toHaveURL(`${FEATURE_PAGE}?from=mail`);
      // And the link that opens the dialog again keeps it.
      await expect(links.linkButton()).toHaveAttribute(
        'href',
        `${links.linkDialogPath(feature.slug)}?from=mail`,
      );
    });
  });

  test.describe(`the dialog that ${dialog.name}, left twice before the browser has gone back`, () => {
    test('is left once by a Cancel pressed twice in one task: the list is still one step back', async ({
      page,
    }) => {
      const links = dialog.driver(page);
      await install(page);
      await arriveOnTheFeature(page, feature);
      await links.openLinkDialog();

      await pressTwiceInOneFrame(
        links.linkDialog().getByRole('button', { name: 'Cancel' }),
      );

      await expect(links.linkDialog()).toHaveCount(0);
      await expect(page).toHaveURL(FEATURE_PAGE);
      await expectBackLeavesFor(page, LIST);
    });
  });
}

/** Closes the open dialog, by its Cancel button, its cross or the Escape key. */
async function leave(page: Page, way: Way) {
  const dialog = page.getByRole('dialog');

  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else {
    await dialog
      .getByRole('button', {
        exact: true,
        name: way === 'Cancel' ? 'Cancel' : 'Close',
      })
      .click();
  }
}
