import { devices } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { settle } from '../_support/assertions/accessibility';
import {
  expectInside,
  expectNoHorizontalScroll,
  expectOnScreen,
  expectReachable,
  expectScrollsInside,
  expectWordsWhole,
} from '../_support/assertions/layout';
import { EntitlementDetailDriver } from '../_support/drivers/entitlement-detail.driver';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureEntitlementLinksDriver } from '../_support/drivers/feature-entitlement-links.driver';
import { FeatureFlagDetailDriver } from '../_support/drivers/feature-flag-detail.driver';
import { FeatureFlagLinksDriver } from '../_support/drivers/feature-flag-links.driver';
import { FlagFeatureLinkDriver } from '../_support/drivers/flag-feature-link.driver';
import { LinkedFeaturesCardDriver } from '../_support/drivers/linked-features-card.driver';
import { ObjectFeatureLinkDriver } from '../_support/drivers/object-feature-link.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import {
  LONG_LINK_ENTITLEMENTS,
  LONG_LINK_FLAGS,
  LONG_LINKS_FEATURE,
} from '../feature-catalog/feature-catalog.links-long-world';
import { LINKED_FEATURES } from '../feature-catalog/feature-catalog.links-world';
import {
  createFeatureLinksCatalogModel,
  createLongLinkedEntitlementsModel,
  createLongLinkedFlagsModel,
  createLongLinksFeatureCatalogModel,
} from '../feature-catalog/feature-catalog.scenarios';

// The links of a Feature on the narrowest phone the screens are checked at: the page of a Feature
// whose two cards hold links with names no phone has room for keeps the width of the screen, each
// table scrolling inside its card; the two dialogs that link and the confirmation that unlinks fit
// the screen with their buttons within reach and a tap does what a click does; and the cards of the
// page of a flag and of an entitlement, with a Feature whose name is as long, do not widen their page,
// and what those pages open to manage their links fits the screen too, what they say when there is
// nothing to send and when a write is refused included.

const WIDTH = 375;

test.use({
  ...devices['Pixel 5'],
  locale: 'en-US',
  timezoneId: 'UTC',
  viewport: { height: 812, width: WIDTH },
});

const [WORDY_FLAG, UNBROKEN_FLAG, FREE_FLAG] = LONG_LINK_FLAGS as [
  (typeof LONG_LINK_FLAGS)[number],
  (typeof LONG_LINK_FLAGS)[number],
  (typeof LONG_LINK_FLAGS)[number],
];
const [WORDY_ENTITLEMENT, UNBROKEN_ENTITLEMENT, FREE_ENTITLEMENT] =
  LONG_LINK_ENTITLEMENTS as [
    (typeof LONG_LINK_ENTITLEMENTS)[number],
    (typeof LONG_LINK_ENTITLEMENTS)[number],
    (typeof LONG_LINK_ENTITLEMENTS)[number],
  ];

async function openFeature(
  page: Parameters<typeof installFeatureCatalogWorld>[0],
) {
  const features = new FeatureCatalogDriver(page);
  await installFeatureCatalogWorld(page, createLongLinksFeatureCatalogModel(), {
    entitlements: createLongLinkedEntitlementsModel(),
    flags: createLongLinkedFlagsModel(),
  });
  await features.gotoFeature(LONG_LINKS_FEATURE.slug, LONG_LINKS_FEATURE.name);
  await settle(page);

  return {
    entitlements: new FeatureEntitlementLinksDriver(page),
    features,
    flags: new FeatureFlagLinksDriver(page),
  };
}

test.describe('the cards of the links of a Feature, on the narrowest phone', () => {
  test('keep the width of the screen with long names, each table scrolling inside its card', async ({
    page,
  }) => {
    const { entitlements, features, flags } = await openFeature(page);
    await expect(flags.rows()).toHaveCount(2);
    await expect(entitlements.rows()).toHaveCount(2);

    await expectNoHorizontalScroll(page, WIDTH);
    for (const card of [flags.card(), entitlements.card()]) {
      await expectOnScreen(page, card);
      await expectScrollsInside(card.getByRole('table'));
    }
    await expectOnScreen(page, features.timeline());
    // The buttons of the headers are in the cards, on the screen.
    for (const [button, card] of [
      [flags.linkButton(), flags.card()],
      [entitlements.linkButton(), entitlements.card()],
    ] as const) {
      await expectReachable(page, button);
      await expectInside(card, button);
    }
    await expectReachable(page, flags.showEndedSwitch());
    await expectReachable(page, entitlements.showEndedSwitch());
  });

  test('keep the width of the screen with the links that ended shown', async ({
    page,
  }) => {
    const { entitlements, flags } = await openFeature(page);

    await flags.showEnded();
    await entitlements.showEnded();
    await settle(page);

    await expectNoHorizontalScroll(page, WIDTH);
    await expectScrollsInside(flags.card().getByRole('table'));
  });

  test('bring the controls of a row within reach by scrolling its table, and a tap on them does what a click does', async ({
    page,
  }) => {
    const { flags } = await openFeature(page);
    const writes = recordWrites(
      page,
      /^\/api\/features\/[^/]+\/feature-flags(\/.*)?$/,
    );

    // The role and the unlink of a row are in columns the card scrolls to.
    await expectReachable(page, flags.roleTrigger(UNBROKEN_FLAG.name));
    await expectReachable(page, flags.unlinkButton(UNBROKEN_FLAG.name));
    await expectNoHorizontalScroll(page, WIDTH);

    await flags.roleTrigger(UNBROKEN_FLAG.name).tap();
    const editor = flags
      .inline()
      .editor(`Edit the role of ${UNBROKEN_FLAG.name}`);
    await expect(editor).toBeVisible();
    await expectOnScreen(page, editor);
    await editor
      .getByRole('group')
      .getByRole('button', { name: 'Gating', exact: true })
      .tap();
    await expectToast(page, 'Change saved: Role');
    expect(writes.map(({ body }) => body)).toEqual([{ role: 'GATING' }]);
    await expectNoHorizontalScroll(page, WIDTH);
  });
});

test.describe('the first column of the tables of a Feature, on a phone', () => {
  // The floor of the first column, under which a name is one word to a line.
  const FLOOR = 208;

  for (const width of [375, 320]) {
    test(`keeps room for a name and its slug at ${width} px, which wrap between words and not inside them`, async ({
      page,
    }) => {
      await page.setViewportSize({ height: 812, width });
      const features = new FeatureCatalogDriver(page);
      const flags = new FeatureFlagLinksDriver(page);
      const entitlements = new FeatureEntitlementLinksDriver(page);
      await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());

      for (const [feature, links, name] of [
        [LINKED_FEATURES.severalFlags, flags, 'Checkout kill switch'],
        [LINKED_FEATURES.entitlementsOnly, entitlements, 'Audit retention'],
      ] as const) {
        await features.gotoFeature(feature.slug, feature.name);
        const cell = links.row(name).getByRole('cell').first();
        await expect(cell).toBeVisible();
        await settle(page);

        const header = links.card().getByRole('columnheader').first();
        for (const column of [header, cell]) {
          expect((await column.boundingBox())?.width).toBeGreaterThanOrEqual(
            FLOOR,
          );
        }
        for (const row of await links.rows().all()) {
          await expectWordsWhole(row.getByRole('cell').first());
        }
        await expectNoHorizontalScroll(page, width);
        await expectScrollsInside(links.card().getByRole('table'));
      }
    });
  }
});

test.describe('the dialogs of the links of a Feature, on the narrowest phone', () => {
  test('the dialog that links a flag fits the screen with a flag whose name is long, its controls within reach, and a tap links it', async ({
    page,
  }) => {
    const { flags } = await openFeature(page);
    const writes = recordWrites(
      page,
      /^\/api\/features\/[^/]+\/feature-flags(\/.*)?$/,
    );

    // The card is below the fold: the page is where it was behind the dialog, and after it.
    await flags.linkButton().scrollIntoViewIfNeeded();
    const top = () =>
      flags.card().evaluate((card) => card.getBoundingClientRect().top);
    const before = await top();
    await flags.linkButton().tap();
    await expect(flags.linkDialog()).toBeVisible();
    await settle(page);
    await expectOnScreen(page, flags.linkDialog());
    expect(await top()).toBe(before);
    await expectNoHorizontalScroll(page, WIDTH);

    await flags.flagField().tap();
    const option = page.getByRole('option', { name: /Offer the new wallet/ });
    await expect(option).toBeVisible();
    await settle(page);
    await expectOnScreen(page, option);
    await expectNoHorizontalScroll(page, WIDTH);
    await option.tap();
    await expect(flags.flagField()).toContainText('Offer the new wallet');
    await settle(page);

    await expectOnScreen(page, flags.linkDialog());
    await expectNoHorizontalScroll(page, WIDTH);
    for (const control of [
      flags.flagField(),
      flags.roleSelect(),
      flags.linkDialog().getByRole('button', { name: 'Cancel' }),
      flags.submitLinkButton(),
    ]) {
      await expectReachable(page, control);
    }
    await flags.submitLinkButton().tap();

    await expectToast(page, `Linked to ${FREE_FLAG.name}`);
    await expect(flags.linkDialog()).toBeHidden();
    expect(await top()).toBe(before);
    expect(writes).toEqual([
      {
        body: null,
        method: 'PUT',
        pathname: `/api/features/${LONG_LINKS_FEATURE.slug}/feature-flags/${FREE_FLAG.slug}`,
      },
    ]);
    await expectNoHorizontalScroll(page, WIDTH);
  });

  test('the dialog that links an entitlement fits the screen the same way, and shows the refusal of a link within reach', async ({
    page,
  }) => {
    const model = createLongLinksFeatureCatalogModel();
    model.setNextProblem('linkFeatureToEntitlement', {
      code: 'LinkFeatureToEntitlement.NotFound',
      detail: 'Feature "checkout-redesign" not found',
      status: 404,
    });
    const features = new FeatureCatalogDriver(page);
    const entitlements = new FeatureEntitlementLinksDriver(page);
    await installFeatureCatalogWorld(page, model, {
      entitlements: createLongLinkedEntitlementsModel(),
      flags: createLongLinkedFlagsModel(),
    });
    await features.gotoFeature(
      LONG_LINKS_FEATURE.slug,
      LONG_LINKS_FEATURE.name,
    );

    await entitlements.linkButton().tap();
    await expect(entitlements.linkDialog()).toBeVisible();
    await entitlements.entitlementField().tap();
    const option = page.getByRole('option', { name: /Months of payment/ });
    await expect(option).toBeVisible();
    await expectOnScreen(page, option);
    await option.tap();
    await entitlements.submitLinkButton().tap();

    await expect(entitlements.linkDialog()).toContainText(
      'This feature no longer exists.',
    );
    await settle(page);
    await expectOnScreen(page, entitlements.linkDialog());
    await expectNoHorizontalScroll(page, WIDTH);
    await expectReachable(page, entitlements.submitLinkButton());
    await expectReachable(
      page,
      entitlements.linkDialog().getByRole('button', { name: 'Cancel' }),
    );
  });

  test('the refusal of a flag that another Feature serves stays in the dialog, with a name in one word wrapped inside it', async ({
    page,
  }) => {
    const holder = { name: `H${'y'.repeat(70)}`, slug: 'holder' };
    const model = createLongLinksFeatureCatalogModel();
    model.createFeature(holder);
    model.linkFeatureToFlag(holder.slug, FREE_FLAG.slug);
    const features = new FeatureCatalogDriver(page);
    const flags = new FeatureFlagLinksDriver(page);
    await installFeatureCatalogWorld(page, model, {
      entitlements: createLongLinkedEntitlementsModel(),
      flags: createLongLinkedFlagsModel(),
    });
    await features.gotoFeature(
      LONG_LINKS_FEATURE.slug,
      LONG_LINKS_FEATURE.name,
    );

    await flags.linkButton().tap();
    await expect(flags.linkDialog()).toBeVisible();
    await flags.flagField().tap();
    const option = page.getByRole('option', { name: /Offer the new wallet/ });
    await expect(option).toBeVisible();
    await option.tap();
    await flags.submitLinkButton().tap();

    const refusal = flags
      .linkDialog()
      .getByText(`This flag already serves the feature “${holder.name}”.`);
    await expect(refusal).toBeVisible();
    await settle(page);
    // The dialog scrolls inside itself with no scrollbar: what is wider than it is cut off.
    await expectInside(flags.linkDialog(), refusal);
    await expectInside(flags.linkDialog(), flags.flagField());
    await expectOnScreen(page, flags.linkDialog());
    await expectNoHorizontalScroll(page, WIDTH);
  });

  test('the confirmation that unlinks fits the screen with a long name, its two buttons within reach, and a tap unlinks', async ({
    page,
  }) => {
    const { flags } = await openFeature(page);
    const writes = recordWrites(
      page,
      /^\/api\/features\/[^/]+\/feature-flags(\/.*)?$/,
    );

    await expectReachable(page, flags.unlinkButton(WORDY_FLAG.name));
    await flags.unlinkButton(WORDY_FLAG.name).tap();
    const dialog = flags.unlinkDialog(WORDY_FLAG.name);
    await expect(dialog).toBeVisible();
    await settle(page);

    await expectOnScreen(page, dialog);
    await expectNoHorizontalScroll(page, WIDTH);
    await expectReachable(page, flags.cancelUnlinkButton(WORDY_FLAG.name));
    await expectReachable(page, flags.confirmUnlinkButton(WORDY_FLAG.name));
    await flags.confirmUnlinkButton(WORDY_FLAG.name).tap();

    await expectToast(page, `Unlinked from ${WORDY_FLAG.name}`);
    await expect(flags.row(WORDY_FLAG.name)).toHaveCount(0);
    expect(writes).toEqual([
      {
        body: null,
        method: 'DELETE',
        pathname: `/api/features/${LONG_LINKS_FEATURE.slug}/feature-flags/${WORDY_FLAG.slug}`,
      },
    ]);
    await expectNoHorizontalScroll(page, WIDTH);
  });

  test('the confirmation of an entitlement with a name in one word fits the screen', async ({
    page,
  }) => {
    const { entitlements } = await openFeature(page);

    await expectReachable(
      page,
      entitlements.unlinkButton(UNBROKEN_ENTITLEMENT.name),
    );
    await entitlements.unlinkButton(UNBROKEN_ENTITLEMENT.name).tap();
    const dialog = entitlements.unlinkDialog(UNBROKEN_ENTITLEMENT.name);
    await expect(dialog).toBeVisible();
    await settle(page);

    await expectOnScreen(page, dialog);
    await expectNoHorizontalScroll(page, WIDTH);
    await expectReachable(
      page,
      entitlements.confirmUnlinkButton(UNBROKEN_ENTITLEMENT.name),
    );
    await expectReachable(
      page,
      entitlements.cancelUnlinkButton(UNBROKEN_ENTITLEMENT.name),
    );
  });
});

test.describe('the cards of the Features on the page of a flag and of an entitlement, on the narrowest phone', () => {
  test('the page of a flag keeps the width of the screen with a Feature whose name is long', async ({
    page,
  }) => {
    const flag = new FeatureFlagDetailDriver(page);
    await installFeatureCatalogWorld(
      page,
      createLongLinksFeatureCatalogModel(),
      {
        entitlements: createLongLinkedEntitlementsModel(),
        flags: createLongLinkedFlagsModel(),
      },
    );
    await flag.goto(WORDY_FLAG.slug);
    await flag.expectLoaded(WORDY_FLAG.name);
    const card = new LinkedFeaturesCardDriver(page, 'flag');
    await card.expectNames([LONG_LINKS_FEATURE.name]);
    await settle(page);

    await expectNoHorizontalScroll(page, WIDTH);
    await expectOnScreen(page, card.card());
    await expectReachable(page, card.link(LONG_LINKS_FEATURE.name));
    await expectInside(card.card(), card.stage(LONG_LINKS_FEATURE.name));
  });

  test('the page of a flag links a Feature whose name is long with a tap, and unlinks it, its dialogs fitting the screen', async ({
    page,
  }) => {
    const flag = new FeatureFlagDetailDriver(page);
    await installFeatureCatalogWorld(
      page,
      createLongLinksFeatureCatalogModel(),
      {
        entitlements: createLongLinkedEntitlementsModel(),
        flags: createLongLinkedFlagsModel(),
      },
    );
    await flag.goto(FREE_FLAG.slug);
    await flag.expectLoaded(FREE_FLAG.name);
    const card = new FlagFeatureLinkDriver(page);
    await expect(card.linkButton()).toBeVisible();
    await settle(page);
    await expectNoHorizontalScroll(page, WIDTH);
    await expectInside(card.card(), card.linkButton());

    await card.linkButton().tap();
    await expect(card.linkDialog()).toBeVisible();
    await card.featureField().tap();
    const option = page.getByRole('option', {
      name: new RegExp(LONG_LINKS_FEATURE.name),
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
      card.roleSelect(),
      card.linkDialog().getByRole('button', { name: 'Cancel' }),
      card.submitLinkButton(),
    ]) {
      await expectInside(card.linkDialog(), control);
      await expectReachable(page, control);
    }
    await card.submitLinkButton().tap();
    await expect(card.linkDialog()).toBeHidden();
    await card.expectNames([LONG_LINKS_FEATURE.name]);
    await settle(page);
    await expectNoHorizontalScroll(page, WIDTH);
    await expectInside(card.card(), card.roleTrigger(FREE_FLAG.name));
    await expectReachable(page, card.unlinkButton(LONG_LINKS_FEATURE.name));

    await card.unlinkButton(LONG_LINKS_FEATURE.name).tap();
    const dialog = card.unlinkDialog(LONG_LINKS_FEATURE.name);
    await expect(dialog).toBeVisible();
    await settle(page);
    await expectOnScreen(page, dialog);
    await expectNoHorizontalScroll(page, WIDTH);
    await expectReachable(
      page,
      card.cancelUnlinkButton(LONG_LINKS_FEATURE.name),
    );
    await card.confirmUnlinkButton(LONG_LINKS_FEATURE.name).tap();
    await expect(card.empty()).toBeVisible();
  });

  test('the page of an entitlement keeps the width of the screen with a Feature whose name is long', async ({
    page,
  }) => {
    const entitlement = new EntitlementDetailDriver(page);
    await installFeatureCatalogWorld(
      page,
      createLongLinksFeatureCatalogModel(),
      {
        entitlements: createLongLinkedEntitlementsModel(),
        flags: createLongLinkedFlagsModel(),
      },
    );
    await entitlement.goto(WORDY_ENTITLEMENT.slug);
    await entitlement.expectLoaded(WORDY_ENTITLEMENT.name);
    const card = new LinkedFeaturesCardDriver(page, 'entitlement');
    await card.expectNames([LONG_LINKS_FEATURE.name]);
    await settle(page);

    await expectNoHorizontalScroll(page, WIDTH);
    await expectOnScreen(page, card.card());
    await expectReachable(page, card.link(LONG_LINKS_FEATURE.name));
    await expectInside(card.card(), card.stage(LONG_LINKS_FEATURE.name));
  });

  test('the page of an entitlement links a Feature whose name is long with a tap, and unlinks it, its dialogs fitting the screen', async ({
    page,
  }) => {
    const entitlement = new EntitlementDetailDriver(page);
    await installFeatureCatalogWorld(
      page,
      createLongLinksFeatureCatalogModel(),
      {
        entitlements: createLongLinkedEntitlementsModel(),
        flags: createLongLinkedFlagsModel(),
      },
    );
    await entitlement.goto(FREE_ENTITLEMENT.slug);
    await entitlement.expectLoaded(FREE_ENTITLEMENT.name);
    const card = new ObjectFeatureLinkDriver(page, 'entitlement');
    await expect(card.linkButton()).toBeVisible();
    await settle(page);
    await expectNoHorizontalScroll(page, WIDTH);
    await expectInside(card.card(), card.linkButton());

    await card.linkButton().tap();
    await expect(card.linkDialog()).toBeVisible();
    await card.featureField().tap();
    const option = page.getByRole('option', {
      name: new RegExp(LONG_LINKS_FEATURE.name),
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
    await expect(card.linkDialog()).toBeHidden();
    await card.expectNames([LONG_LINKS_FEATURE.name]);
    await settle(page);
    await expectNoHorizontalScroll(page, WIDTH);
    await expectInside(card.card(), card.linkButton());
    await expectReachable(page, card.unlinkButton(LONG_LINKS_FEATURE.name));

    await card.unlinkButton(LONG_LINKS_FEATURE.name).tap();
    const dialog = card.unlinkDialog(LONG_LINKS_FEATURE.name);
    await expect(dialog).toBeVisible();
    await settle(page);
    await expectOnScreen(page, dialog);
    await expectNoHorizontalScroll(page, WIDTH);
    await expectReachable(
      page,
      card.cancelUnlinkButton(LONG_LINKS_FEATURE.name),
    );
    await card.confirmUnlinkButton(LONG_LINKS_FEATURE.name).tap();
    await expect(card.empty()).toBeVisible();
  });
});

test.describe('what the pages of a flag and of an entitlement say when there is nothing to do or a write is refused, on the narrowest phone', () => {
  const install = (
    page: Parameters<typeof installFeatureCatalogWorld>[0],
    model = createLongLinksFeatureCatalogModel(),
  ) =>
    installFeatureCatalogWorld(page, model, {
      entitlements: createLongLinkedEntitlementsModel(),
      flags: createLongLinkedFlagsModel(),
    });

  test('the dialog of a flag that serves a Feature whose name is long wraps it inside itself', async ({
    page,
  }) => {
    await install(page);
    const card = new FlagFeatureLinkDriver(page);
    await page.goto(card.linkDialogPath(WORDY_FLAG.slug));
    const notice = card
      .linkDialog()
      .getByText(
        `This flag already serves the feature “${LONG_LINKS_FEATURE.name}”.`,
      );
    await expect(notice).toBeVisible();
    await settle(page);

    await expectOnScreen(page, card.linkDialog());
    await expectInside(card.linkDialog(), notice);
    await expectNoHorizontalScroll(page, WIDTH);
  });

  for (const kind of ['flag', 'entitlement'] as const) {
    test(`the refusals of the page of the ${kind}, in its dialog and in its confirmation, fit the screen with a long name`, async ({
      page,
    }) => {
      const [linked, free, link, unlink] =
        kind === 'flag'
          ? ([
              WORDY_FLAG,
              FREE_FLAG,
              'linkFeatureToFlag',
              'unlinkFeatureFromFlag',
            ] as const)
          : ([
              WORDY_ENTITLEMENT,
              FREE_ENTITLEMENT,
              'linkFeatureToEntitlement',
              'unlinkFeatureFromEntitlement',
            ] as const);
      const operations = {
        linkFeatureToFlag: 'LinkFeatureToFlag.NotFound',
        linkFeatureToEntitlement: 'LinkFeatureToEntitlement.NotFound',
        unlinkFeatureFromFlag: 'UnlinkFeatureFromFlag.NotFound',
        unlinkFeatureFromEntitlement: 'UnlinkFeatureFromEntitlement.NotFound',
      } as const;
      const model = createLongLinksFeatureCatalogModel();
      for (const operation of [link, unlink]) {
        model.setNextProblem(operation, {
          code: operations[operation],
          detail: 'Feature "checkout-redesign" not found',
          status: 404,
        });
      }
      await install(page, model);
      const card =
        kind === 'flag'
          ? new FlagFeatureLinkDriver(page)
          : new ObjectFeatureLinkDriver(page, kind);
      const sentence = `The feature “${LONG_LINKS_FEATURE.name}” no longer exists.`;
      const open = async (slug: string) =>
        page.goto(
          kind === 'flag'
            ? `/feature-flags/${slug}`
            : `/catalog/entitlements/${slug}`,
        );

      await open(free.slug);
      await card.linkButton().tap();
      await card.featureField().tap();
      await page
        .getByRole('option', { name: new RegExp(LONG_LINKS_FEATURE.name) })
        .tap();
      await card.submitLinkButton().tap();
      const inDialog = card.linkDialog().getByText(sentence);
      await expect(inDialog).toBeVisible();
      await settle(page);
      await expectOnScreen(page, card.linkDialog());
      await expectInside(card.linkDialog(), inDialog);
      await expectNoHorizontalScroll(page, WIDTH);

      await open(linked.slug);
      await card.unlinkButton(LONG_LINKS_FEATURE.name).tap();
      await card.confirmUnlinkButton(LONG_LINKS_FEATURE.name).tap();
      const dialog = card.unlinkDialog(LONG_LINKS_FEATURE.name);
      const inConfirmation = dialog.getByText(sentence);
      await expect(inConfirmation).toBeVisible();
      await settle(page);
      await expectOnScreen(page, dialog);
      await expectInside(dialog, inConfirmation);
      await expectReachable(
        page,
        card.cancelUnlinkButton(LONG_LINKS_FEATURE.name),
      );
      await expectNoHorizontalScroll(page, WIDTH);
    });
  }
});
