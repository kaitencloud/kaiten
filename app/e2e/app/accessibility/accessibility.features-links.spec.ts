import { expect, test } from '../_support/app-test';
import {
  expectAccessibleInBothThemes,
  expectDialogAccessible,
} from '../_support/assertions/accessibility';
import { EntitlementDetailDriver } from '../_support/drivers/entitlement-detail.driver';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureEntitlementLinksDriver } from '../_support/drivers/feature-entitlement-links.driver';
import { FeatureFlagDetailDriver } from '../_support/drivers/feature-flag-detail.driver';
import { FeatureFlagLinksDriver } from '../_support/drivers/feature-flag-links.driver';
import { FlagFeatureLinkDriver } from '../_support/drivers/flag-feature-link.driver';
import { LinkedFeaturesCardDriver } from '../_support/drivers/linked-features-card.driver';
import { ObjectFeatureLinkDriver } from '../_support/drivers/object-feature-link.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import { FEATURES } from '../feature-catalog/feature-catalog.world';
import { LINKED_FEATURES } from '../feature-catalog/feature-catalog.links-world';
import { LONG_LINKS_FEATURE } from '../feature-catalog/feature-catalog.links-long-world';
import {
  createEmptyFeatureCatalogModel,
  createFeatureLinksCatalogModel,
  createLinkableEntitlementsModel,
  createLinkableFlagsModel,
  createLongLinkedEntitlementsModel,
  createLongLinkedFlagsModel,
  createLongLinksFeatureCatalogModel,
  createSevenLinkedFeaturesCatalogModel,
} from '../feature-catalog/feature-catalog.scenarios';

// The cards of a Feature's links as a person who cannot use a mouse or a screen meets them: no
// violation on the page of a Feature with live links, with the links that ended shown, with no
// link at all, or for a session that may only read; none in the two dialogs that link or in the
// confirmation that unlinks; none on the cards of the page of a flag and of an entitlement, for a
// session that may write as for one that may only read, nor in the dialogs, the confirmations and
// the editor of a role those pages open, with what they say when there is nothing to send and when
// a write is refused; none on the Overview of a release, with its card of Features and the links to
// its zones. Each in both themes.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const CHECKOUT = LINKED_FEATURES.severalFlags;
const BULK_IMPORT = LINKED_FEATURES.endedLinks;
const WORKSPACES = LINKED_FEATURES.entitlementsOnly;
// A Feature that is linked to nothing.
const UNLINKED = FEATURES.backToPlanned;

async function openFeature(
  page: Parameters<typeof installFeatureCatalogWorld>[0],
  feature: { name: string; slug: string },
) {
  const features = new FeatureCatalogDriver(page);
  await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
  await features.gotoFeature(feature.slug, feature.name);

  return {
    entitlements: new FeatureEntitlementLinksDriver(page),
    features,
    flags: new FeatureFlagLinksDriver(page),
  };
}

test.describe('accessibility of the cards of the links of a Feature', () => {
  test('has no WCAG A/AA violations with live links in the flags card, in either theme', async ({
    page,
  }) => {
    const { flags } = await openFeature(page, CHECKOUT);
    await expect(flags.rows()).toHaveCount(5);

    await expectAccessibleInBothThemes(page);
  });

  test('has none with live links in the entitlements card, in either theme', async ({
    page,
  }) => {
    const { entitlements } = await openFeature(page, WORKSPACES);
    await expect(entitlements.rows()).toHaveCount(3);

    await expectAccessibleInBothThemes(page);
  });

  test('has none with the links that ended shown, muted, after the live ones, in either theme', async ({
    page,
  }) => {
    const { entitlements, flags } = await openFeature(page, BULK_IMPORT);

    await flags.showEnded();
    await entitlements.showEnded();
    await expect(flags.row('Legacy importer')).toBeVisible();
    await expect(entitlements.row('Import quota')).toBeVisible();

    await expectAccessibleInBothThemes(page);
  });

  test('has none with the empty states of the two cards, in either theme', async ({
    page,
  }) => {
    const { entitlements, flags } = await openFeature(page, UNLINKED);

    await expect(flags.empty()).toBeVisible();
    await expect(entitlements.empty()).toBeVisible();
    await expectAccessibleInBothThemes(page);
  });

  test('has none for a session that may only read, in either theme', async ({
    page,
  }) => {
    await signInWithScopes(page, SESSION_SCOPES.featuresReaderOfLinks);
    const { flags } = await openFeature(page, CHECKOUT);
    await expect(flags.rows()).toHaveCount(5);
    await flags.showEnded();

    await expectAccessibleInBothThemes(page);
  });

  test('has none for a session that may write and may not read the flags, which is told so, in either theme', async ({
    page,
  }) => {
    await signInWithScopes(page, SESSION_SCOPES.featuresWriteOnly);
    const { flags } = await openFeature(page, CHECKOUT);
    await expect(flags.rows()).toHaveCount(5);
    await expect(flags.card().getByRole('status')).toBeVisible();

    await expectAccessibleInBothThemes(page);
  });

  test('names each control of a row by what it acts on or does, and the switch by what it shows', async ({
    page,
  }) => {
    const { flags } = await openFeature(page, CHECKOUT);

    for (const name of await flags.names()) {
      await expect(flags.unlinkButton(name)).toHaveAccessibleName(
        `Unlink ${name}`,
      );
      // As the other values edited in place: the button is named by the value, and described by
      // what it does.
      await expect(flags.roleTrigger(name)).toHaveAccessibleDescription(
        `Edit the role of ${name}`,
      );
    }
    await expect(flags.showEndedSwitch()).toHaveAccessibleName(
      'Show ended links',
    );
    // A table with a header for each column, and the actions column named for a reader of the page.
    await expect(
      flags.card().getByRole('columnheader', { name: 'Actions' }),
    ).toHaveCount(1);
  });
});

test.describe('accessibility of the dialogs of the links of a Feature', () => {
  // In a window 720 px high the document is scrolled under a dialog by the time it refuses, and
  // axe then takes what the dialog says as out of sight and does not read it. In a window this
  // tall the document has nothing to scroll; the page still scrolls, in its region.
  test.use({ viewport: { height: 2400, width: 1280 } });

  test('has none in the dialog that links a flag, with a role and with the refusal of a flag another Feature has, in either theme', async ({
    page,
  }) => {
    const { flags } = await openFeature(page, BULK_IMPORT);

    await flags.openLinkDialog();
    await flags.chooseRoleInDialog('Gating');
    await expectAccessibleInBothThemes(page);

    await flags.chooseFlag('new checkout flow', /New checkout flow/);
    await flags.submitLinkButton().click();
    await expect(flags.linkDialog()).toContainText(
      'This flag already serves the feature',
    );
    await expectAccessibleInBothThemes(page);
    await expectDialogAccessible(page, flags.linkDialog());
  });

  test('has none in the dialog that links an entitlement, in either theme', async ({
    page,
  }) => {
    const { entitlements } = await openFeature(page, WORKSPACES);

    await entitlements.openLinkDialog();
    await expectAccessibleInBothThemes(page);

    await expectDialogAccessible(page, entitlements.linkDialog());
    await expect(entitlements.linkButton()).toBeFocused();
  });

  test('has none in the dialog that says there is nothing left to link, which Forward reopens after the last flag was linked, in either theme', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const flags = new FeatureFlagLinksDriver(page);
    await installFeatureCatalogWorld(
      page,
      createLongLinksFeatureCatalogModel(),
      {
        entitlements: createLongLinkedEntitlementsModel(),
        flags: createLongLinkedFlagsModel(),
      },
    );
    await features.gotoFeature(
      LONG_LINKS_FEATURE.slug,
      LONG_LINKS_FEATURE.name,
    );
    await flags.openLinkDialog();
    await flags.chooseFlag('wallet', /Offer the new wallet/);
    await flags.submitLinkButton().click();
    await expect(flags.linkDialog()).toBeHidden();

    await page.goForward();

    await expect(flags.linkDialog()).toContainText(
      'No feature flag is left to link to this feature.',
    );
    await expect(flags.submitLinkButton()).toHaveCount(0);
    await expectAccessibleInBothThemes(page);
  });

  test('has none in the list of choices of a picker that is open, in either theme', async ({
    page,
  }) => {
    const { entitlements } = await openFeature(page, WORKSPACES);

    await entitlements.openLinkDialog();
    await entitlements.entitlementField().click();
    await expect(page.getByRole('option').first()).toBeVisible();

    await expectAccessibleInBothThemes(page);
  });

  test('has none in the confirmation that unlinks a flag, nor in the one that unlinks an entitlement, in either theme', async ({
    page,
  }) => {
    const { entitlements, flags } = await openFeature(page, CHECKOUT);

    await flags.openUnlinkDialog('Checkout rollout');
    await expectAccessibleInBothThemes(page);
    await expectDialogAccessible(page, flags.unlinkDialog('Checkout rollout'));
    await expect(flags.unlinkButton('Checkout rollout')).toBeFocused();

    await page.goto(`/catalog/features/${WORKSPACES.slug}`);
    await entitlements.openUnlinkDialog('Seats');
    await expectAccessibleInBothThemes(page);
    await expectDialogAccessible(page, entitlements.unlinkDialog('Seats'));
  });

  test('has none in the editor of a role that is open, in either theme', async ({
    page,
  }) => {
    const { flags } = await openFeature(page, CHECKOUT);

    // Opened from the keyboard: a pointer over the value dims it, which is the editors' own hover.
    await flags.roleTrigger('Checkout banner').focus();
    await page.keyboard.press('Enter');
    await expect(
      flags.inline().editor('Edit the role of Checkout banner'),
    ).toBeVisible();

    await expectAccessibleInBothThemes(page);
  });
});

test.describe('accessibility of the cards of the Features on the page of a flag and of an entitlement', () => {
  test('has none on the card of the Feature a flag releases, nor on the one of a flag that releases none, in either theme', async ({
    page,
  }) => {
    const flag = new FeatureFlagDetailDriver(page);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await flag.goto('new-checkout-flow');
    await flag.expectLoaded('New checkout flow');
    const card = new LinkedFeaturesCardDriver(page, 'flag');
    await card.expectNames(['New checkout']);
    await expectAccessibleInBothThemes(page);

    await flag.goto('dark-theme-toggle');
    await flag.expectLoaded('Dark theme toggle');
    await expect(card.empty()).toBeVisible();
    await expectAccessibleInBothThemes(page);
  });

  test('has none on the card of the Features an entitlement grants, folded and unfolded, in either theme', async ({
    page,
  }) => {
    const entitlement = new EntitlementDetailDriver(page);
    await installFeatureCatalogWorld(
      page,
      createSevenLinkedFeaturesCatalogModel(),
      {
        entitlements: createLinkableEntitlementsModel(),
        flags: createLinkableFlagsModel(),
      },
    );
    await entitlement.goto('seats');
    await entitlement.expectLoaded('Seats');
    const card = new LinkedFeaturesCardDriver(page, 'entitlement');
    await expect(card.rows()).toHaveCount(5);
    await expectAccessibleInBothThemes(page);

    await card.moreButton().click();
    await expect(card.rows()).toHaveCount(7);
    await expectAccessibleInBothThemes(page);
  });

  test('has none on the card of a session that may not read the Features, in either theme', async ({
    page,
  }) => {
    await signInWithScopes(page, SESSION_SCOPES.flagsReader);
    const flag = new FeatureFlagDetailDriver(page);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await flag.goto('new-checkout-flow');
    await flag.expectLoaded('New checkout flow');
    await expect(
      new LinkedFeaturesCardDriver(page, 'flag').needsScope(),
    ).toBeVisible();

    await expectAccessibleInBothThemes(page);
  });
});

test.describe('accessibility of the Overview of a release', () => {
  // The card of its Features stands below a window 720 px high, and axe does not read the text
  // that is out of sight in a region that scrolls: the window is tall enough to hold it.
  test.use({ viewport: { height: 2400, width: 1280 } });

  test('has none on a release that runs in zones, with the card of its Features, in either theme', async ({
    page,
  }) => {
    const card = new ObjectFeatureLinkDriver(page, 'release');
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await page.goto('/releases/release-1-4-0');
    await card.expectNames(['Dashboard widgets', BULK_IMPORT.name]);
    // The arrows to the zones are on the page, and named after their zone.
    await expect(
      page.getByRole('link', { name: /^Open the deployment zone / }).first(),
    ).toBeVisible();

    await expectAccessibleInBothThemes(page);
  });
});

test.describe('accessibility of what the page of a flag does to its link to a Feature', () => {
  async function openFlag(
    page: Parameters<typeof installFeatureCatalogWorld>[0],
    slug: string,
    name: string,
  ) {
    const flag = new FeatureFlagDetailDriver(page);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await flag.goto(slug);
    await flag.expectLoaded(name);

    return new FlagFeatureLinkDriver(page);
  }

  test('has none in the dialog that links it, with a Feature and a role chosen, in either theme, and gives the focus back', async ({
    page,
  }) => {
    const card = await openFlag(page, 'dark-theme-toggle', 'Dark theme toggle');

    await card.openLinkDialog();
    await card.chooseFeature('bulk', /Bulk import/);
    await card.chooseRoleInDialog('Gating');
    await expectAccessibleInBothThemes(page);
    await expectDialogAccessible(page, card.linkDialog());
    await expect(card.linkButton()).toBeFocused();
  });

  test('has none in the list of choices of the Features, in either theme', async ({
    page,
  }) => {
    const card = await openFlag(page, 'dark-theme-toggle', 'Dark theme toggle');

    await card.openLinkDialog();
    await card.featureField().click();
    await expect(page.getByRole('option').first()).toBeVisible();

    await expectAccessibleInBothThemes(page);
  });

  test('has none in the confirmation that unlinks, nor in the editor of the role, which name what they act on, in either theme', async ({
    page,
  }) => {
    const card = await openFlag(page, 'new-checkout-flow', 'New checkout flow');

    await expect(card.unlinkButton('New checkout')).toHaveAccessibleName(
      'Unlink from New checkout',
    );
    await expect(
      card.roleTrigger('New checkout flow'),
    ).toHaveAccessibleDescription('Edit the role of New checkout flow');
    await card.openUnlinkDialog('New checkout');
    await expectAccessibleInBothThemes(page);
    await expectDialogAccessible(page, card.unlinkDialog('New checkout'));
    await expect(card.unlinkButton('New checkout')).toBeFocused();

    // Opened from the keyboard: a pointer over the value dims it, which is the editors' own hover.
    await card.roleTrigger('New checkout flow').focus();
    await page.keyboard.press('Enter');
    await expect(
      card.inline().editor('Edit the role of New checkout flow'),
    ).toBeVisible();
    await expectAccessibleInBothThemes(page);
  });
});

test.describe('accessibility of what the page of an entitlement does to its links to Features', () => {
  async function openSeats(
    page: Parameters<typeof installFeatureCatalogWorld>[0],
  ) {
    const entitlement = new EntitlementDetailDriver(page);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await entitlement.goto('seats');
    await entitlement.expectLoaded('Seats');

    return new ObjectFeatureLinkDriver(page, 'entitlement');
  }

  test('has none in the dialog that links one, with its list of Features and one chosen, in either theme, and gives the focus back', async ({
    page,
  }) => {
    const card = await openSeats(page);

    await card.openLinkDialog();
    await card.featureField().click();
    await expect(
      page.getByRole('option', { name: /Bulk import/ }),
    ).toBeVisible();
    await expectAccessibleInBothThemes(page);
    await page.getByRole('option', { name: /Bulk import/ }).click();
    await expect(card.featureField()).toContainText('Bulk import');
    await expectAccessibleInBothThemes(page);
    await expectDialogAccessible(page, card.linkDialog());
    await expect(card.linkButton()).toBeFocused();
  });

  test('has none in the confirmation that unlinks, which names what it acts on, in either theme', async ({
    page,
  }) => {
    const card = await openSeats(page);

    await expect(card.unlinkButton('Team workspaces')).toHaveAccessibleName(
      'Unlink from Team workspaces',
    );
    await card.openUnlinkDialog('Team workspaces');
    await expectAccessibleInBothThemes(page);
    await expectDialogAccessible(page, card.unlinkDialog('Team workspaces'));
    await expect(card.unlinkButton('Team workspaces')).toBeFocused();
  });
});

test.describe('accessibility of the pages of a flag and of an entitlement when there is nothing to do or a write is refused', () => {
  test('has none on their cards for a session that may only read, nor on the card of a combined entitlement, in either theme', async ({
    page,
  }) => {
    await signInWithScopes(page, SESSION_SCOPES.featuresReaderOfLinks);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());

    await page.goto('/feature-flags/new-checkout-flow');
    const flag = new LinkedFeaturesCardDriver(page, 'flag');
    await flag.expectNames(['New checkout']);
    await expectAccessibleInBothThemes(page);

    await page.goto('/catalog/entitlements/seats');
    const entitlement = new LinkedFeaturesCardDriver(page, 'entitlement');
    await entitlement.expectNames(['Team workspaces']);
    await expectAccessibleInBothThemes(page);

    await page.goto('/catalog/entitlements/api-calls');
    await expect(entitlement.empty()).toBeVisible();
    await expectAccessibleInBothThemes(page);

    await page.goto('/catalog/entitlements/total-usage');
    await expect(entitlement.card()).toContainText(
      'A combined entitlement is never granted',
    );
    await expectAccessibleInBothThemes(page);
  });

  test('has none in the dialog of a flag that serves a Feature, which has nothing to send, in either theme', async ({
    page,
  }) => {
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    const card = new FlagFeatureLinkDriver(page);
    await page.goto(card.linkDialogPath('new-checkout-flow'));

    await expect(card.linkDialog()).toContainText(
      'This flag already serves the feature',
    );
    await expectAccessibleInBothThemes(page);
    await expectDialogAccessible(page, card.linkDialog());
  });

  test('has none in the dialogs that have no Feature to offer, in either theme', async ({
    page,
  }) => {
    await installFeatureCatalogWorld(page, createEmptyFeatureCatalogModel());

    for (const [kind, path] of [
      ['flag', '/feature-flags/dark-theme-toggle/link-feature'],
      ['entitlement', '/catalog/entitlements/seats/link-feature'],
    ] as const) {
      const card = new ObjectFeatureLinkDriver(page, kind);
      await page.goto(path);
      await expect(card.linkDialog()).toContainText(
        'Your organization has no feature yet.',
      );
      await expectAccessibleInBothThemes(page);
    }
  });

  test('has none in the dialog and the confirmation of a flag that say why a write was refused, in either theme', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('linkFeatureToFlag', {
      code: 'LinkFeatureToFlag.NotFound',
      detail: 'Feature "bulk-import" not found',
      status: 404,
    });
    model.setNextProblem('unlinkFeatureFromFlag', {
      code: 'UnlinkFeatureFromFlag.NotFound',
      detail: 'Feature "new-checkout" not found',
      status: 404,
    });
    await installFeatureCatalogWorld(page, model);
    const card = new FlagFeatureLinkDriver(page);

    await page.goto('/feature-flags/dark-theme-toggle');
    await card.openLinkDialog();
    await card.chooseFeature('bulk', /Bulk import/);
    await card.submitLinkButton().click();
    await expect(card.linkDialog()).toContainText(
      'The feature “Bulk import” no longer exists.',
    );
    await expectAccessibleInBothThemes(page);

    await page.goto('/feature-flags/new-checkout-flow');
    await card.openUnlinkDialog('New checkout');
    await card.confirmUnlinkButton('New checkout').click();
    await expect(card.unlinkDialog('New checkout')).toContainText(
      'The feature “New checkout” no longer exists.',
    );
    await expectAccessibleInBothThemes(page);
  });

  test('has none in the dialog and the confirmation of an entitlement that say why a write was refused, in either theme', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('linkFeatureToEntitlement', {
      code: 'LinkFeatureToEntitlement.NotFound',
      detail: 'Feature "bulk-import" not found',
      status: 404,
    });
    model.setNextProblem('unlinkFeatureFromEntitlement', {
      code: 'UnlinkFeatureFromEntitlement.NotFound',
      detail: 'Feature "team-workspaces" not found',
      status: 404,
    });
    await installFeatureCatalogWorld(page, model);
    const card = new ObjectFeatureLinkDriver(page, 'entitlement');

    await page.goto('/catalog/entitlements/seats');
    await card.openLinkDialog();
    await card.chooseFeature('bulk', /Bulk import/);
    await card.submitLinkButton().click();
    await expect(card.linkDialog()).toContainText(
      'The feature “Bulk import” no longer exists.',
    );
    await expectAccessibleInBothThemes(page);

    await page.goto('/catalog/entitlements/seats');
    await card.openUnlinkDialog('Team workspaces');
    await card.confirmUnlinkButton('Team workspaces').click();
    await expect(card.unlinkDialog('Team workspaces')).toContainText(
      'The feature “Team workspaces” no longer exists.',
    );
    await expectAccessibleInBothThemes(page);
  });
});
