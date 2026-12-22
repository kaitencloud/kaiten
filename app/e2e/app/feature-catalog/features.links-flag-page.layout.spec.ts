import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import { settle } from '../_support/assertions/accessibility';
import { expectInside } from '../_support/assertions/layout';
import { FeatureFlagDetailDriver } from '../_support/drivers/feature-flag-detail.driver';
import { FlagFeatureLinkDriver } from '../_support/drivers/flag-feature-link.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { FeatureFlagAppModel } from '../_support/model/feature-flag-app-model';
import { linkableFlagRecords } from './feature-catalog.links-world';
import { createFeatureLinksCatalogModel } from './feature-catalog.scenarios';

// Where the card of the Feature a flag serves stands on the Overview of the flag: beside the general
// information, above the Beta card, where the page has columns, and right after the general
// information where it has one. The other specs of the page of a flag say what the card does.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const FLAG = { name: 'New checkout flow', slug: 'new-checkout-flow' };

/** The copy shown to the customers of a beta. */
const LONG_COPY = {
  description: 'Pay in one page instead of four. '.repeat(12),
  title: 'A faster checkout, on a single page',
};

/**
 * The flags, with that one at a beta stage customers see and a long copy shown to them: its Beta
 * card makes the third column longer than all there is beside it.
 */
const flagsInALongBeta = () =>
  new FeatureFlagAppModel({
    featureFlags: linkableFlagRecords().map((flag) =>
      flag.slug === FLAG.slug
        ? {
            ...flag,
            metadata: { ...LONG_COPY, stage: 'public_beta' },
          }
        : flag,
    ),
  });

async function openFlag(
  page: Page,
  size: { height: number; width: number },
  flags?: FeatureFlagAppModel,
) {
  await page.setViewportSize(size);
  await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel(), {
    flags,
  });
  const flag = new FeatureFlagDetailDriver(page);
  await flag.goto(FLAG.slug);
  await flag.expectLoaded(FLAG.name);
  const card = new FlagFeatureLinkDriver(page);
  await card.expectNames(['New checkout']);
  await expect(card.roleTrigger(FLAG.name)).toBeVisible();
  await settle(page);

  return { card, flag };
}

async function boxOf(element: Locator) {
  const box = await element.boundingBox();
  if (!box) {
    throw new Error('The element is not drawn.');
  }

  return { ...box, bottom: box.y + box.height, right: box.x + box.width };
}

for (const size of [
  { height: 900, width: 1440 },
  { height: 900, width: 1280 },
]) {
  test(`stands beside the general information, whole without a scroll, at ${size.width}×${size.height}`, async ({
    page,
  }) => {
    const { card, flag } = await openFlag(page, size);
    const general = await boxOf(flag.overviewCard('General Information'));
    const feature = await boxOf(card.card());
    const beta = await boxOf(flag.overviewCard('Beta'));

    expect(feature.y).toBeCloseTo(general.y, 0);
    expect(feature.x).toBeGreaterThan(general.right);
    expect(feature.bottom).toBeLessThanOrEqual(size.height);
    expect(beta.x).toBeCloseTo(feature.x, 0);
    expect(beta.y).toBeGreaterThan(feature.bottom);
  });
}

test('leaves no hole under the general information when the third column is longer', async ({
  page,
}) => {
  const { flag } = await openFlag(
    page,
    { height: 900, width: 1280 },
    flagsInALongBeta(),
  );
  const general = await boxOf(flag.overviewCard('General Information'));
  const beta = await boxOf(flag.overviewCard('Beta'));

  for (const title of ['Default Variant Strategy', 'Metadata']) {
    const under = await boxOf(flag.overviewCard(title));
    // The gap between two cards.
    expect(under.y - general.bottom).toBeCloseTo(16, 0);
    expect(under.right).toBeLessThanOrEqual(general.right + 1);
    expect(under.bottom).toBeLessThan(beta.bottom);
  }
});

test('opens the list of the roles under the role, whole, in the narrow column', async ({
  page,
}) => {
  const { card } = await openFlag(page, { height: 900, width: 1280 });
  const trigger = await boxOf(card.roleTrigger(FLAG.name));
  const editor = await card.inline().open(`Edit the role of ${FLAG.name}`);
  await settle(page);
  const list = await boxOf(editor);

  expect(list.y).toBeGreaterThanOrEqual(trigger.bottom);
  expect(list.y - trigger.bottom).toBeLessThan(16);
  expect(list.x).toBeLessThan(trigger.right);
  expect(list.right).toBeGreaterThan(trigger.x);
  // Each role can be pressed: none is cut off by the card or by the one under it.
  const roles = editor.getByRole('button');
  await expect(roles).toHaveCount(5);
  for (const role of await roles.all()) {
    await role.click({ trial: true });
  }
});

test('comes right after the general information where the page has one column, "Unlink" close to the name', async ({
  page,
}) => {
  const { card, flag } = await openFlag(page, { height: 900, width: 1024 });
  const general = await boxOf(flag.overviewCard('General Information'));
  const feature = await boxOf(card.card());
  const beta = await boxOf(flag.overviewCard('Beta'));

  expect(feature.x).toBeCloseTo(general.x, 0);
  expect(feature.width).toBeCloseTo(general.width, 0);
  expect(feature.y).toBeGreaterThan(general.bottom);
  expect(beta.y).toBeGreaterThan(feature.bottom);
  const strategy = await boxOf(flag.overviewCard('Default Variant Strategy'));
  expect(strategy.y).toBeGreaterThan(beta.bottom);

  const name = await boxOf(card.link('New checkout'));
  const unlink = await boxOf(card.unlinkButton('New checkout'));
  expect(unlink.right - name.x).toBeLessThan(480);
});

for (const width of [375, 1280]) {
  test(`keeps every card, and what it holds, in its width at ${width} px with long values`, async ({
    page,
  }) => {
    const slug = `${'a-long-slug-'.repeat(8)}end`;
    const name = 'Show the redesigned payment step to every customer '.repeat(
      3,
    );
    const [first] = linkableFlagRecords();
    await page.setViewportSize({ height: 900, width });
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel(), {
      flags: new FeatureFlagAppModel({
        featureFlags: [
          {
            ...first,
            description:
              'Pays in one page instead of four, with the cards, the addresses and the vouchers of the customer already there when it opens.',
            event_name: 'checkout.'.repeat(14),
            metadata: { ...LONG_COPY, stage: 'public_beta' },
            name: name.trim(),
            slug,
          },
        ],
      }),
    });
    const flag = new FeatureFlagDetailDriver(page);
    await flag.goto(slug);
    await flag.expectLoaded(name.trim());
    await new FlagFeatureLinkDriver(page).expectNames(['New checkout']);
    await settle(page);

    for (const title of [
      'General Information',
      'Feature',
      'Beta',
      'Default Variant Strategy',
      'Metadata',
    ]) {
      const card = await boxOf(flag.overviewCard(title));
      expect(card.right, title).toBeLessThanOrEqual(width - 16);
    }

    const general = flag.overviewCard('General Information');
    for (const value of [
      general.getByTitle('Edit name'),
      general.getByText(slug, { exact: true }),
      general.getByText('checkout.'.repeat(14), { exact: true }),
    ]) {
      await expectInside(general, value);
    }
    // The pencil of a value stands between the label of its row and the value.
    const description = general.getByTitle('Edit description');
    const label = await boxOf(
      general.getByText('Description', { exact: true }),
    );
    const pencil = await boxOf(description.locator('svg'));
    expect(pencil.x).toBeGreaterThanOrEqual(label.right);
    expect(pencil.right).toBeLessThanOrEqual((await boxOf(description)).x);
  });
}
