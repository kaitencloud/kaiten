import type { Page } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
} from '../_support/assertions/history';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureEntitlementLinksDriver } from '../_support/drivers/feature-entitlement-links.driver';
import { FeatureFlagLinksDriver } from '../_support/drivers/feature-flag-links.driver';
import { FeatureReleaseLinksDriver } from '../_support/drivers/feature-release-links.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { LINKED_FEATURES } from './feature-catalog.links-world';
import { createFeatureLinksCatalogModel } from './feature-catalog.scenarios';

// The switches of the ended links of the three cards of a Feature's page, which are in the address:
// a reload and a shared address give the same view, the back button leaves the page instead of
// undoing the toggles, and what opens, leaves and succeeds in a dialog that links keeps them.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

// A Feature with links to flags, to entitlements and to Releases that ended.
const IMPORT = LINKED_FEATURES.endedLinks;

const LIST = '/catalog/features';
const PAGE = `${LIST}/${IMPORT.slug}`;
const FLAGS_ON = 'endedFlags=true';
const ENTITLEMENTS_ON = 'endedEntitlements=true';
const BOTH_ON = `${FLAGS_ON}&${ENTITLEMENTS_ON}`;
const RELEASES_ON = 'endedReleases=true';
const ALL_ON = `${BOTH_ON}&${RELEASES_ON}`;
const HISTORY_READS = new RegExp(`^/api/features/${IMPORT.slug}/history$`);

async function install(page: Page) {
  await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());

  return {
    entitlements: new FeatureEntitlementLinksDriver(page),
    features: new FeatureCatalogDriver(page),
    flags: new FeatureFlagLinksDriver(page),
    releases: new FeatureReleaseLinksDriver(page),
  };
}

/** The page of the Feature opened by an address, with the search `search`. */
async function openAt(page: Page, search = '') {
  const drivers = await install(page);
  await page.goto(search ? `${PAGE}?${search}` : PAGE);
  await drivers.features.expectPageLoaded(IMPORT.name);
  // The cards have their links, live or none, before anything is read off them.
  await expect(drivers.flags.row('Import beta')).toBeVisible();
  await expect(drivers.releases.row('v1.4.0')).toBeVisible();

  return drivers;
}

type Drivers = Awaited<ReturnType<typeof install>>;

/** Which of the three cards show their ended links, by their switches and by their rows. */
async function expectShown(
  { entitlements, flags, releases }: Drivers,
  shown: { entitlements: boolean; flags: boolean; releases?: boolean },
) {
  await expect(releases.showEndedSwitch()).toBeChecked({
    checked: shown.releases === true,
  });
  await releases.expectVersions(
    shown.releases
      ? ['v1.6.0', 'v1.4.0', 'v1.3.0', 'v1.2.0']
      : ['v1.6.0', 'v1.4.0'],
  );
  await expect(flags.showEndedSwitch()).toBeChecked({ checked: shown.flags });
  await flags.expectNames(
    shown.flags
      ? ['Import beta', 'Import wizard', 'Legacy importer']
      : ['Import beta'],
  );
  await expect(entitlements.showEndedSwitch()).toBeChecked({
    checked: shown.entitlements,
  });
  await entitlements.expectNames(
    shown.entitlements ? ['Import rows', 'Import quota'] : [],
  );
}

test.describe('the switches of the ended links, in the address', () => {
  test('write a parameter each, and take it away when turned off', async ({
    page,
  }) => {
    const drivers = await openAt(page);
    await expect(page).toHaveURL(PAGE);

    await drivers.flags.showEnded();
    await expect(page).toHaveURL(`${PAGE}?${FLAGS_ON}`);
    await expectShown(drivers, { entitlements: false, flags: true });

    await drivers.entitlements.showEnded();
    await expect(page).toHaveURL(`${PAGE}?${BOTH_ON}`);
    await expectShown(drivers, { entitlements: true, flags: true });

    await drivers.flags.showEnded(false);
    await expect(page).toHaveURL(`${PAGE}?${ENTITLEMENTS_ON}`);
    await expectShown(drivers, { entitlements: true, flags: false });

    await drivers.releases.showEnded();
    await expect(page).toHaveURL(`${PAGE}?${ENTITLEMENTS_ON}&${RELEASES_ON}`);
    await expectShown(drivers, {
      entitlements: true,
      flags: false,
      releases: true,
    });

    await drivers.entitlements.showEnded(false);
    await expect(page).toHaveURL(`${PAGE}?${RELEASES_ON}`);
    await expectShown(drivers, {
      entitlements: false,
      flags: false,
      releases: true,
    });

    await drivers.releases.showEnded(false);
    await expect(page).toHaveURL(PAGE);
    await expectShown(drivers, { entitlements: false, flags: false });
  });

  test('stay as they were when the page is reloaded', async ({ page }) => {
    const drivers = await openAt(page);
    await drivers.flags.showEnded();
    await drivers.entitlements.showEnded();
    await drivers.releases.showEnded();
    await expect(page).toHaveURL(`${PAGE}?${ALL_ON}`);

    await page.reload();
    await drivers.features.expectPageLoaded(IMPORT.name);

    await expect(page).toHaveURL(`${PAGE}?${ALL_ON}`);
    await expectShown(drivers, {
      entitlements: true,
      flags: true,
      releases: true,
    });
  });

  for (const [name, search, shown] of [
    ['of the flags', FLAGS_ON, { entitlements: false, flags: true }],
    [
      'of the entitlements',
      ENTITLEMENTS_ON,
      { entitlements: true, flags: false },
    ],
    [
      'of the Releases',
      RELEASES_ON,
      { entitlements: false, flags: false, releases: true },
    ],
    [
      'of the flags and the entitlements',
      BOTH_ON,
      { entitlements: true, flags: true },
    ],
    [
      'of every card',
      ALL_ON,
      { entitlements: true, flags: true, releases: true },
    ],
    [
      'of none, for values that do not read',
      'endedFlags=yes&endedEntitlements=1&endedReleases=on',
      { entitlements: false, flags: false },
    ],
  ] as const) {
    test(`open a shared address with the ended links ${name}`, async ({
      page,
    }) => {
      const drivers = await openAt(page, search);

      await expectShown(drivers, shown);
    });
  }

  test('take the place of the entry: the back button leaves the page, whatever was toggled', async ({
    page,
  }) => {
    const drivers = await install(page);
    await arriveFromAnotherPage(page, LIST, () =>
      drivers.features.open(IMPORT.name),
    );
    await drivers.features.expectPageLoaded(IMPORT.name);

    await drivers.flags.showEnded();
    await drivers.flags.showEnded(false);
    await drivers.flags.showEnded();
    await drivers.entitlements.showEnded();
    await expect(page).toHaveURL(`${PAGE}?${BOTH_ON}`);

    await expectBackLeavesFor(page, LIST);
  });

  // The page scrolls in a region of its own, and the router only ever takes the window back to
  // its top: this case cannot tell whether the write asks it not to (`resetScroll: false`), which
  // the unit test of the route holds. It tells that a switch does not draw the page again from its
  // top, which would lose the place of the person in that region.
  test('keep the place reached in the region the page scrolls in, and do not read the history again', async ({
    page,
  }) => {
    // A window the page does not fit in, so that there is a position to lose.
    await page.setViewportSize({ height: 500, width: 1280 });
    const reads = recordWrites(page, HISTORY_READS, ['GET']);
    const drivers = await openAt(page);
    await drivers.features.expectEntryCount(17);
    await drivers.entitlements.showEndedSwitch().scrollIntoViewIfNeeded();
    const region = page.getByRole('region', { name: IMPORT.name });
    const scrolled = () => region.evaluate((element) => element.scrollTop);
    const before = await scrolled();
    expect(before).toBeGreaterThan(0);
    const readBefore = reads.length;

    await drivers.entitlements.showEnded();
    await expect(drivers.entitlements.row('Import quota')).toBeVisible();

    expect(await scrolled()).toBe(before);
    expect(readBefore).toBeGreaterThan(0);
    expect(reads).toHaveLength(readBefore);
  });
});

test.describe('a dialog that links, opened with the ended links shown', () => {
  const DIALOGS = [
    {
      choose: ({ flags }: Drivers) => flags.chooseFlag('csv', /CSV columns/),
      links: ({ flags }: Drivers) => flags,
      linked: 'CSV columns',
      name: 'a flag',
    },
    {
      choose: ({ entitlements }: Drivers) =>
        entitlements.chooseEntitlement('api', /API calls/),
      links: ({ entitlements }: Drivers) => entitlements,
      linked: 'API calls',
      name: 'an entitlement',
    },
    {
      choose: ({ releases }: Drivers) => releases.chooseRelease('v1.5.0-rc1'),
      links: ({ releases }: Drivers) => releases,
      linked: 'v1.5.0-rc1',
      name: 'a Release',
    },
  ];

  for (const dialog of DIALOGS) {
    test(`keeps them in its address while ${dialog.name} is linked, and leaves them on`, async ({
      page,
    }) => {
      const drivers = await openAt(page, ALL_ON);
      const links = dialog.links(drivers);
      const dialogAddress = `${links.linkDialogPath(IMPORT.slug)}?${ALL_ON}`;
      await expect(links.linkButton()).toHaveAttribute('href', dialogAddress);

      await links.openLinkDialog();
      await expect(page).toHaveURL(dialogAddress);
      await dialog.choose(drivers);
      await links.submitLinkButton().click();

      await expectToast(page, `Linked to ${dialog.linked}`);
      await expect(links.linkDialog()).toHaveCount(0);
      await expect(page).toHaveURL(`${PAGE}?${ALL_ON}`);
      await expect(links.row(dialog.linked)).toBeVisible();
      await expect(links.showEndedSwitch()).toBeChecked();
    });

    test(`for ${dialog.name}, left without linking, gives the page back as it was`, async ({
      page,
    }) => {
      const drivers = await openAt(page, ALL_ON);
      const links = dialog.links(drivers);
      await links.openLinkDialog();

      await page.keyboard.press('Escape');

      await expect(links.linkDialog()).toHaveCount(0);
      await expect(page).toHaveURL(`${PAGE}?${ALL_ON}`);
      await expect(links.linkButton()).toBeFocused();
      await expectShown(drivers, {
        entitlements: true,
        flags: true,
        releases: true,
      });
    });

    test(`for ${dialog.name}, opened by its address, is left for the page with them on`, async ({
      page,
    }) => {
      const drivers = await install(page);
      const links = dialog.links(drivers);
      await page.goto(`${links.linkDialogPath(IMPORT.slug)}?${ALL_ON}`);
      await expect(links.linkDialog()).toBeVisible();

      await links
        .linkDialog()
        .getByRole('button', { exact: true, name: 'Cancel' })
        .click();

      await expect(page).toHaveURL(`${PAGE}?${ALL_ON}`);
      await expectShown(drivers, {
        entitlements: true,
        flags: true,
        releases: true,
      });
    });
  }

  test('is opened from the empty state with the switch of the other card kept', async ({
    page,
  }) => {
    // Every link of this Feature to an entitlement has ended: that card is empty while its
    // switch is off.
    const { entitlements } = await openAt(page, FLAGS_ON);
    const address = `${entitlements.linkDialogPath(IMPORT.slug)}?${FLAGS_ON}`;

    await expect(
      entitlements.empty().getByRole('link', { name: 'Link an entitlement' }),
    ).toHaveAttribute('href', address);
    await entitlements
      .empty()
      .getByRole('link', { name: 'Link an entitlement' })
      .click();

    await expect(page).toHaveURL(address);
    await expect(entitlements.linkDialog()).toBeVisible();
  });
});
