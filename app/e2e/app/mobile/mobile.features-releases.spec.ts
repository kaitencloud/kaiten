import { devices } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { settle } from '../_support/assertions/accessibility';
import {
  expectHoldsItsText,
  expectInside,
  expectNoHorizontalScroll,
  expectOnScreen,
  expectReachable,
  expectRegionNotWider,
  expectScrollsInside,
} from '../_support/assertions/layout';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureReleaseLinksDriver } from '../_support/drivers/feature-release-links.driver';
import { ObjectFeatureLinkDriver } from '../_support/drivers/object-feature-link.driver';
import { ReleaseDetailDriver } from '../_support/drivers/release-detail.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import {
  LONG_FREE_FEATURE,
  LONG_LINKS_FEATURE,
  LONG_RELEASES,
  LONG_UNBROKEN_FEATURE,
} from '../feature-catalog/feature-catalog.links-long-world';
import {
  createLongReleaseLinksCatalogModel,
  createLongReleasesModel,
} from '../feature-catalog/feature-catalog.scenarios';

// The links of a Feature to Releases on the narrowest phone the screens are checked at, with
// versions and names no screen has room for: the card of the Releases of a Feature's page and the
// card of the Features of a Release's page keep the width of the screen, what is wider scrolling
// inside its own region; the dialogs that link and the confirmations that unlink fit the screen
// with their buttons within reach, and a tap does what a click does. The card of a Release's page
// sits under the components up to the widest screens, and holds its rows at that width too.

const WIDTH = 375;

test.use({
  ...devices['Pixel 5'],
  locale: 'en-US',
  timezoneId: 'UTC',
  viewport: { height: 812, width: WIDTH },
});

const [WORDY, UNBROKEN, FREE] = LONG_RELEASES as [
  (typeof LONG_RELEASES)[number],
  (typeof LONG_RELEASES)[number],
  (typeof LONG_RELEASES)[number],
];
const LINKS = /^\/api\/features\/[^/]+\/releases(\/.*)?$/;

type Page = Parameters<typeof installFeatureCatalogWorld>[0];

const install = (page: Page, model = createLongReleaseLinksCatalogModel()) =>
  installFeatureCatalogWorld(page, model, {
    releases: createLongReleasesModel(),
  });

async function openFeature(page: Page) {
  const features = new FeatureCatalogDriver(page);
  await install(page);
  await features.gotoFeature(LONG_LINKS_FEATURE.slug, LONG_LINKS_FEATURE.name);
  const releases = new FeatureReleaseLinksDriver(page);
  await expect(releases.rows()).toHaveCount(2);
  await settle(page);

  return { features, releases };
}

async function openRelease(
  page: Page,
  release: { slug: string },
  model = createLongReleaseLinksCatalogModel(),
) {
  await install(page, model);
  await page.goto(`/releases/${release.slug}`);

  return new ObjectFeatureLinkDriver(page, 'release');
}

test.describe('the card of the Releases of a Feature, on the narrowest phone', () => {
  test('keeps the width of the screen with long versions, the links that ended shown, its table scrolling inside it', async ({
    page,
  }) => {
    const { features, releases } = await openFeature(page);

    await expectNoHorizontalScroll(page, WIDTH);
    await expectOnScreen(page, releases.card());
    await expectReachable(page, releases.linkButton());
    await expectInside(releases.card(), releases.linkButton());
    await expectReachable(page, releases.showEndedSwitch());
    await releases.showEnded();
    await expect(releases.rows()).toHaveCount(3);
    await settle(page);

    await expectNoHorizontalScroll(page, WIDTH);
    await expectScrollsInside(releases.card().getByRole('table'));
    await expectOnScreen(page, features.timeline());
    // The sentences of the timeline name the versions, and wrap. The box of an entry keeps its
    // width whatever its text does: what is measured is the link to the Release, and the region
    // the timeline scrolls in.
    const sentences = features.entriesOfKind('releaseLink');
    await expect(sentences).toHaveCount(4);
    for (const entry of await sentences.all()) {
      await expectInside(entry, entry.getByRole('link'));
    }
    await expectRegionNotWider(features.timeline());
  });

  test('links a release with a tap and unlinks it, its dialog and its confirmation fitting the screen', async ({
    page,
  }) => {
    const { releases } = await openFeature(page);
    const writes = recordWrites(page, LINKS);

    await releases.linkButton().tap();
    await expect(releases.linkDialog()).toBeVisible();
    await releases.releaseField().tap();
    const option = page.getByRole('option', { name: FREE.version });
    await expect(option).toBeVisible();
    await settle(page);
    await expectOnScreen(page, option);
    await option.tap();
    await settle(page);

    await expectOnScreen(page, releases.linkDialog());
    await expectNoHorizontalScroll(page, WIDTH);
    for (const control of [
      releases.releaseField(),
      releases.linkDialog().getByRole('button', { name: 'Cancel' }),
      releases.submitLinkButton(),
    ]) {
      await expectInside(releases.linkDialog(), control);
      await expectReachable(page, control);
    }
    await releases.submitLinkButton().tap();
    await expectToast(page, `Linked to ${FREE.version}`);
    await expect(releases.linkDialog()).toBeHidden();
    await expect(releases.rows()).toHaveCount(3);
    await settle(page);
    await expectNoHorizontalScroll(page, WIDTH);

    // The table is scrolled to its end, as a thumb does: the column of the actions is there.
    await releases
      .card()
      .locator('[data-slot="table-container"]')
      .evaluate((table) => {
        table.scrollLeft = table.scrollWidth;
      });
    await expectReachable(page, releases.unlinkButton(UNBROKEN.version));
    await releases.unlinkButton(UNBROKEN.version).tap();
    const confirmation = releases.unlinkDialog(UNBROKEN.version);
    await expect(confirmation).toBeVisible();
    await settle(page);
    await expectOnScreen(page, confirmation);
    await expectNoHorizontalScroll(page, WIDTH);
    for (const button of [
      releases.cancelUnlinkButton(UNBROKEN.version),
      releases.confirmUnlinkButton(UNBROKEN.version),
    ]) {
      await expectInside(confirmation, button);
      await expectReachable(page, button);
    }
    await releases.confirmUnlinkButton(UNBROKEN.version).tap();
    await expect(releases.row(UNBROKEN.version)).toHaveCount(0);
    expect(writes.map(({ method }) => method)).toEqual(['PUT', 'DELETE']);
  });
});

/** Every row of the card, its name, its stage and its unlink are inside the card. */
async function expectRowsInside(card: ObjectFeatureLinkDriver) {
  for (const name of [LONG_LINKS_FEATURE.name, LONG_UNBROKEN_FEATURE.name]) {
    for (const part of [
      card.row(name),
      card.link(name),
      card.stage(name),
      card.unlinkButton(name),
    ]) {
      await expectInside(card.card(), part);
    }
    await expectHoldsItsText(card.link(name));
  }
}

test.describe('the card of the Features on the page of a release, on the narrowest phone', () => {
  for (const [release, written] of [
    [WORDY, 'in words'],
    [UNBROKEN, 'in one word'],
  ] as const) {
    for (const width of [375, 1024]) {
      test(`keeps the page in its width at ${width} px with a version ${written} and long names of Features`, async ({
        page,
      }) => {
        await page.setViewportSize({ height: 812, width });
        const card = await openRelease(page, release);
        await expect(card.rows()).toHaveCount(release === WORDY ? 2 : 1);
        await settle(page);

        await expectNoHorizontalScroll(page, width);
        await expectRegionNotWider(card.card());
        await expectOnScreen(page, card.card());
        await expectReachable(page, card.linkButton());
        await expectInside(card.card(), card.linkButton());
        // The version, the slug and the id of the general information wrap inside their card,
        // and the version in the title stays on the screen. The line that says when the release
        // was created is as wide as the card inside its margins, which no value runs into.
        const general = new ReleaseDetailDriver(page).overviewCard(
          'General Information',
        );
        await expectHoldsItsText(general);
        await expectInside(
          general.getByText('Created at'),
          general.getByText(release.id, { exact: true }),
        );
        const title = page.getByRole('heading', {
          level: 1,
          name: release.version,
        });
        await expectOnScreen(page, title);
        await expectHoldsItsText(title);
      });
    }
  }

  for (const width of [375, 1024]) {
    test(`holds each row inside the card at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ height: 812, width });
      const card = await openRelease(page, WORDY);
      await expect(card.rows()).toHaveCount(2);
      await settle(page);

      await expectRowsInside(card);
      await expectNoHorizontalScroll(page, width);
    });
  }

  // The third column of the grid is narrower than a row of the card until the screen is wider.
  test('sits the card under the components, as wide as they are, at 1024 px', async ({
    page,
  }) => {
    await page.setViewportSize({ height: 812, width: 1024 });
    const card = await openRelease(page, WORDY);
    await expect(card.rows()).toHaveCount(2);
    await settle(page);

    const components = await new ReleaseDetailDriver(page)
      .overviewCard('Components')
      .boundingBox();
    const features = await card.card().boundingBox();
    expect(components).not.toBeNull();
    expect(features?.x).toBeCloseTo(components?.x ?? 0, 0);
    expect(features?.width).toBeCloseTo(components?.width ?? 0, 0);
    expect(features?.y).toBeGreaterThan(
      (components?.y ?? 0) + (components?.height ?? 0),
    );
  });

  test('links a Feature whose name is long with a tap and unlinks it, its dialog and its confirmation fitting the screen', async ({
    page,
  }) => {
    const card = await openRelease(page, FREE);
    await expect(card.empty()).toBeVisible();
    await settle(page);
    await expectNoHorizontalScroll(page, WIDTH);

    await card.linkButton().tap();
    await expect(card.linkDialog()).toBeVisible();
    await card.featureField().tap();
    const option = page.getByRole('option', {
      name: new RegExp(LONG_FREE_FEATURE.name),
    });
    await expect(option).toBeVisible();
    await settle(page);
    await expectOnScreen(page, option);
    await option.tap();
    await settle(page);

    await expectOnScreen(page, card.linkDialog());
    await expectNoHorizontalScroll(page, WIDTH);
    for (const control of [
      card.featureField(),
      card.linkDialog().getByRole('button', { name: 'Cancel' }),
      card.submitLinkButton(),
    ]) {
      await expectInside(card.linkDialog(), control);
      await expectReachable(page, control);
    }
    await card.submitLinkButton().tap();
    await expect(card.linkDialog()).toHaveCount(0);
    await card.expectNames([LONG_FREE_FEATURE.name]);
    await settle(page);
    await expectNoHorizontalScroll(page, WIDTH);

    await card.unlinkButton(LONG_FREE_FEATURE.name).tap();
    const confirmation = card.unlinkDialog(LONG_FREE_FEATURE.name);
    await expect(confirmation).toBeVisible();
    await settle(page);
    await expectOnScreen(page, confirmation);
    await expectNoHorizontalScroll(page, WIDTH);
    await expectReachable(
      page,
      card.cancelUnlinkButton(LONG_FREE_FEATURE.name),
    );
    await card.confirmUnlinkButton(LONG_FREE_FEATURE.name).tap();
    await expect(card.empty()).toBeVisible();
  });

  test('shows the refusals of its dialog and of its confirmation within the screen', async ({
    page,
  }) => {
    const model = createLongReleaseLinksCatalogModel();
    model.setNextProblem('linkFeatureToRelease', {
      code: 'LinkFeatureToRelease.ReleaseNotFound',
      detail: `Release "${WORDY.slug}" not found`,
      status: 404,
    });
    model.setNextProblem('unlinkFeatureFromRelease', {
      code: 'UnlinkFeatureFromRelease.NotLinked',
      detail: `Release "${WORDY.slug}" is not named`,
      status: 404,
    });
    const card = await openRelease(page, WORDY, model);
    await expect(card.rows()).toHaveCount(2);

    await card.linkButton().tap();
    await card.featureField().tap();
    await page
      .getByRole('option', { name: new RegExp(LONG_FREE_FEATURE.name) })
      .tap();
    await card.submitLinkButton().tap();
    const inDialog = card
      .linkDialog()
      .getByText('This release no longer exists.');
    await expect(inDialog).toBeVisible();
    await settle(page);
    await expectOnScreen(page, card.linkDialog());
    await expectInside(card.linkDialog(), inDialog);
    await expectNoHorizontalScroll(page, WIDTH);
    await card.linkDialog().getByRole('button', { name: 'Cancel' }).tap();

    await card.unlinkButton(LONG_UNBROKEN_FEATURE.name).tap();
    await card.confirmUnlinkButton(LONG_UNBROKEN_FEATURE.name).tap();
    const confirmation = card.unlinkDialog(LONG_UNBROKEN_FEATURE.name);
    const inConfirmation = confirmation.getByText(
      `This release is no longer linked to the feature “${LONG_UNBROKEN_FEATURE.name}”.`,
    );
    await expect(inConfirmation).toBeVisible();
    await settle(page);
    await expectOnScreen(page, confirmation);
    await expectInside(confirmation, inConfirmation);
    await expectReachable(
      page,
      card.cancelUnlinkButton(LONG_UNBROKEN_FEATURE.name),
    );
    await expectNoHorizontalScroll(page, WIDTH);
  });
});
