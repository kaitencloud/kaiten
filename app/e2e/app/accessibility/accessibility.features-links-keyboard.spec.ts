import type { Page } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { expectFocusTrapped } from '../_support/assertions/focus';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureEntitlementLinksDriver } from '../_support/drivers/feature-entitlement-links.driver';
import { FeatureFlagLinksDriver } from '../_support/drivers/feature-flag-links.driver';
import { FlagFeatureLinkDriver } from '../_support/drivers/flag-feature-link.driver';
import { LinkedFeaturesCardDriver } from '../_support/drivers/linked-features-card.driver';
import { ObjectFeatureLinkDriver } from '../_support/drivers/object-feature-link.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { updateMswMocks } from '../_support/mocks/install-app-mocks';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import {
  createLinkableEntitlementsModel,
  createLinkableFlagsModel,
  createLongLinkedEntitlementsModel,
  createLongLinkedFlagsModel,
  createLongLinksFeatureCatalogModel,
  createSevenLinkedFeaturesCatalogModel,
  createFeatureLinksCatalogModel,
} from '../feature-catalog/feature-catalog.scenarios';
import { LINKED_FEATURES } from '../feature-catalog/feature-catalog.links-world';
import { LONG_LINKS_FEATURE } from '../feature-catalog/feature-catalog.links-long-world';

// The links of a Feature without a mouse: a flag is linked with a role, the role is changed where it
// is shown, a link is ended and the ended ones are shown, and the same for an entitlement, each
// from the keyboard alone, and the focus is where it must be after each dialog closes and after
// each row goes away: back on the control that opened it. When that control is gone, the link to a
// dialog that had the last object there was to link leaves the focus on the title of the page, as
// every dialog that is a route does, and a row that was unlinked leaves it on the link of the
// card, or on the switch of the ended links, which the card always has. The same from the page of a
// flag, for the one Feature it serves, and from the page of an entitlement, where the link that
// opened the dialog stays.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const FLAG_LINKS = /^\/api\/features\/[^/]+\/feature-flags(\/.*)?$/;
const ENTITLEMENT_LINKS = /^\/api\/features\/[^/]+\/entitlements(\/.*)?$/;

const BULK_IMPORT = LINKED_FEATURES.endedLinks;
const WORKSPACES = LINKED_FEATURES.entitlementsOnly;

async function openFeature(
  page: Page,
  feature: { name: string; slug: string },
  setup: Parameters<typeof installFeatureCatalogWorld> extends [
    unknown,
    ...infer Rest,
  ]
    ? Rest
    : never = [createFeatureLinksCatalogModel()],
) {
  const features = new FeatureCatalogDriver(page);
  await installFeatureCatalogWorld(page, ...setup);
  await features.gotoFeature(feature.slug, feature.name);

  return {
    entitlements: new FeatureEntitlementLinksDriver(page),
    features,
    flags: new FeatureFlagLinksDriver(page),
  };
}

/**
 * From the picker that has the focus: Enter opens its list, the search field takes the focus, the
 * text narrows the list to one option, and the arrow and Enter choose it.
 */
async function searchAndChoose(page: Page, text: string) {
  await page.keyboard.press('Enter');
  await expect(page.getByPlaceholder('Search by name or slug')).toBeFocused();
  await page.keyboard.type(text);
  await expect(page.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
}

test.describe('the flags of a Feature, from the keyboard alone', () => {
  test('links a flag with a role: the dialog opens on the flag, the role is the next stop, and the focus goes back to the button', async ({
    page,
  }) => {
    const { flags } = await openFeature(page, BULK_IMPORT);
    const writes = recordWrites(page, FLAG_LINKS);

    await flags.linkButton().focus();
    await page.keyboard.press('Enter');
    await expect(flags.linkDialog()).toBeVisible();
    await expect(flags.flagField()).toBeFocused();
    await searchAndChoose(page, 'csv');
    await expect(flags.flagField()).toContainText('CSV columns');
    await expect(flags.flagField()).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(flags.roleSelect()).toBeFocused();
    await page.keyboard.press('Enter');
    await page
      .getByRole('option', { name: 'Kill switch', exact: true })
      .focus();
    await page.keyboard.press('Enter');
    await expect(flags.roleSelect()).toContainText('Kill switch');
    // The buttons come next, Cancel and then Link.
    await expect(flags.roleSelect()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(
      flags.linkDialog().getByRole('button', { name: 'Cancel' }),
    ).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(flags.submitLinkButton()).toBeFocused();
    await page.keyboard.press('Enter');

    await expectToast(page, 'Linked to CSV columns');
    await expect(flags.linkDialog()).toBeHidden();
    await expect(flags.row('CSV columns')).toContainText('Kill switch');
    await expect(flags.linkButton()).toBeFocused();
    expect(writes).toEqual([
      {
        body: { role: 'KILL_SWITCH' },
        method: 'PUT',
        pathname: '/api/features/bulk-import/feature-flags/csv-columns',
      },
    ]);
  });

  test('holds the focus in the dialog, and gives it back to the button on Escape and on Cancel', async ({
    page,
  }) => {
    const { flags } = await openFeature(page, BULK_IMPORT);

    await flags.linkButton().focus();
    await page.keyboard.press('Enter');
    await expectFocusTrapped(page, flags.linkDialog());
    await page.keyboard.press('Escape');
    await expect(flags.linkDialog()).toBeHidden();
    await expect(flags.linkButton()).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(flags.linkDialog()).toBeVisible();
    await flags.linkDialog().getByRole('button', { name: 'Cancel' }).focus();
    await page.keyboard.press('Enter');
    await expect(flags.linkDialog()).toBeHidden();
    await expect(flags.linkButton()).toBeFocused();
  });

  test('changes the role where it is shown: Enter opens the editor, a choice saves it, and the focus stays on the role', async ({
    page,
  }) => {
    const { flags } = await openFeature(page, BULK_IMPORT);
    const writes = recordWrites(page, FLAG_LINKS);
    const editor = flags.inline().editor('Edit the role of Import beta');

    await flags.roleTrigger('Import beta').focus();
    await page.keyboard.press('Enter');
    await expect(editor).toBeVisible();
    // Escape leaves the role as it was, on the value, with nothing sent.
    await page.keyboard.press('Escape');
    await expect(editor).toBeHidden();
    await expect(flags.roleTrigger('Import beta')).toBeFocused();
    expect(writes).toEqual([]);

    await page.keyboard.press('Enter');
    await expect(editor).toBeVisible();
    await editor
      .getByRole('group')
      .getByRole('button', { name: 'Gating', exact: true })
      .focus();
    await page.keyboard.press('Enter');

    await expect(editor).toBeHidden();
    await expect(flags.row('Import beta')).toContainText('Gating');
    await expect(flags.roleTrigger('Import beta')).toBeFocused();
    expect(writes.map(({ body }) => body)).toEqual([{ role: 'GATING' }]);
  });

  test('unlinks a flag: the confirmation starts on Cancel, Escape keeps the row and its button, and a confirmed unlink gives the focus to the button that links', async ({
    page,
  }) => {
    const { flags } = await openFeature(page, BULK_IMPORT);
    const writes = recordWrites(page, FLAG_LINKS);

    await flags.unlinkButton('Import beta').focus();
    await page.keyboard.press('Enter');
    await expect(flags.unlinkDialog('Import beta')).toBeVisible();
    await expect(flags.cancelUnlinkButton('Import beta')).toBeFocused();
    await expectFocusTrapped(page, flags.unlinkDialog('Import beta'));
    await page.keyboard.press('Escape');
    await expect(flags.unlinkDialog('Import beta')).toBeHidden();
    await expect(flags.unlinkButton('Import beta')).toBeFocused();
    expect(writes).toEqual([]);

    await page.keyboard.press('Enter');
    await expect(flags.cancelUnlinkButton('Import beta')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(flags.confirmUnlinkButton('Import beta')).toBeFocused();
    await page.keyboard.press('Enter');

    await expectToast(page, 'Unlinked from Import beta');
    await expect(flags.row('Import beta')).toHaveCount(0);
    // The row that had the focus is gone: it is on the button that links, which the card still offers.
    await expect(flags.linkButton()).toBeFocused();
    expect(writes).toEqual([
      {
        body: null,
        method: 'DELETE',
        pathname: '/api/features/bulk-import/feature-flags/import-beta',
      },
    ]);
  });

  test('shows the links that ended with the switch, Space turning it on and off, and keeps the focus on it', async ({
    page,
  }) => {
    const { flags } = await openFeature(page, BULK_IMPORT);

    await flags.showEndedSwitch().focus();
    await page.keyboard.press('Space');
    await expect(flags.showEndedSwitch()).toBeChecked();
    // Turning it is a navigation, to the same page: the focus stays where it was.
    await expect(page).toHaveURL(/\?endedFlags=true$/);
    await expect(flags.row('Legacy importer')).toBeVisible();
    // An ended link has no control: nothing to reach in its row.
    await expect(flags.row('Legacy importer').getByRole('button')).toHaveCount(
      0,
    );
    await expect(flags.showEndedSwitch()).toBeFocused();

    await page.keyboard.press('Space');
    await expect(flags.row('Legacy importer')).toHaveCount(0);
    await expect(flags.showEndedSwitch()).toBeFocused();
  });

  test('gives the focus to the title of the page once the last flag there was to link is linked, for the link that opened the dialog is gone', async ({
    page,
  }) => {
    const { flags } = await openFeature(page, LONG_LINKS_FEATURE, [
      createLongLinksFeatureCatalogModel(),
      {
        entitlements: createLongLinkedEntitlementsModel(),
        flags: createLongLinkedFlagsModel(),
      },
    ]);

    await flags.linkButton().focus();
    await page.keyboard.press('Enter');
    await expect(flags.flagField()).toBeFocused();
    await searchAndChoose(page, 'wallet');
    await expect(flags.flagField()).toContainText('Offer the new wallet');
    await flags.submitLinkButton().focus();
    await page.keyboard.press('Enter');

    await expect(flags.linkDialog()).toBeHidden();
    await expect(flags.linkButton()).toHaveCount(0);
    await expect(
      page.getByRole('heading', { level: 1, name: LONG_LINKS_FEATURE.name }),
    ).toBeFocused();
  });

  test('gives the focus to the button that links when an unlink is refused because the link was gone already, and the confirmation is cancelled', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    const { flags } = await openFeature(page, BULK_IMPORT, [model]);

    // Someone else ended the link while the confirmation is open.
    await flags.unlinkButton('Import beta').focus();
    await page.keyboard.press('Enter');
    // The focus is in the confirmation before a key is sent to it.
    await expect(flags.cancelUnlinkButton('Import beta')).toBeFocused();
    model.unlinkFeatureFromFlag(BULK_IMPORT.slug, 'import-beta');
    await updateMswMocks(page, 'featureCatalog', model);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');

    await expect(flags.unlinkDialog('Import beta')).toContainText(
      'This flag is no longer linked to this feature.',
    );
    await expect(flags.row('Import beta')).toHaveCount(0);
    await flags.cancelUnlinkButton('Import beta').focus();
    await page.keyboard.press('Enter');

    await expect(flags.unlinkDialog('Import beta')).toBeHidden();
    await expect(flags.linkButton()).toBeFocused();
  });

  test('and to the switch when the session offers no button that links, for the same refusal', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    await signInWithScopes(page, SESSION_SCOPES.featuresWriteOnly);
    const { flags } = await openFeature(page, BULK_IMPORT, [model]);

    await flags.unlinkButton('Import beta').focus();
    await page.keyboard.press('Enter');
    // The focus is in the confirmation before a key is sent to it.
    await expect(flags.cancelUnlinkButton('Import beta')).toBeFocused();
    model.unlinkFeatureFromFlag(BULK_IMPORT.slug, 'import-beta');
    await updateMswMocks(page, 'featureCatalog', model);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(flags.unlinkDialog('Import beta')).toContainText(
      'This flag is no longer linked to this feature.',
    );
    await expect(flags.row('Import beta')).toHaveCount(0);
    await flags.cancelUnlinkButton('Import beta').focus();
    await page.keyboard.press('Enter');

    await expect(flags.unlinkDialog('Import beta')).toBeHidden();
    await expect(flags.linkButton()).toHaveCount(0);
    await expect(flags.showEndedSwitch()).toBeFocused();
  });
});

test.describe('the entitlements of a Feature, from the keyboard alone', () => {
  test('links an entitlement: the dialog opens on the picker, Enter on a choice links it, and the focus goes back to the button', async ({
    page,
  }) => {
    const { entitlements } = await openFeature(page, WORKSPACES);
    const writes = recordWrites(page, ENTITLEMENT_LINKS);

    await entitlements.linkButton().focus();
    await page.keyboard.press('Enter');
    await expect(entitlements.linkDialog()).toBeVisible();
    await expect(entitlements.entitlementField()).toBeFocused();
    await expectFocusTrapped(page, entitlements.linkDialog());
    await searchAndChoose(page, 'import');
    await expect(entitlements.entitlementField()).toContainText('Import rows');
    await entitlements.submitLinkButton().focus();
    await page.keyboard.press('Enter');

    await expectToast(page, 'Linked to Import rows');
    await expect(entitlements.row('Import rows')).toBeVisible();
    await expect(entitlements.linkButton()).toBeFocused();
    expect(writes).toEqual([
      {
        body: null,
        method: 'PUT',
        pathname: '/api/features/team-workspaces/entitlements/import-rows',
      },
    ]);
  });

  test('unlinks an entitlement: Escape keeps its button, and a confirmed unlink gives the focus to the button that links', async ({
    page,
  }) => {
    const { entitlements } = await openFeature(page, WORKSPACES);

    await entitlements.unlinkButton('Seats').focus();
    await page.keyboard.press('Enter');
    await expect(entitlements.cancelUnlinkButton('Seats')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(entitlements.unlinkDialog('Seats')).toBeHidden();
    await expect(entitlements.unlinkButton('Seats')).toBeFocused();

    await page.keyboard.press('Enter');
    // A Tab sent before the confirmation has taken the focus would be spent on the page behind it,
    // where the timeline has links after this card.
    await expect(entitlements.cancelUnlinkButton('Seats')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(entitlements.confirmUnlinkButton('Seats')).toBeFocused();
    await page.keyboard.press('Enter');

    await expectToast(page, 'Unlinked from Seats');
    await expect(entitlements.row('Seats')).toHaveCount(0);
    await expect(entitlements.linkButton()).toBeFocused();
  });

  test('shows the links that ended with the switch, and keeps the focus on it', async ({
    page,
  }) => {
    const { entitlements } = await openFeature(page, BULK_IMPORT);

    await entitlements.showEndedSwitch().focus();
    await page.keyboard.press('Space');

    await expect(page).toHaveURL(/\?endedEntitlements=true$/);
    await expect(entitlements.row('Import quota')).toBeVisible();
    await expect(entitlements.showEndedSwitch()).toBeFocused();
    await page.keyboard.press('Space');
    await expect(entitlements.row('Import quota')).toHaveCount(0);
    await expect(entitlements.showEndedSwitch()).toBeFocused();
  });

  test('gives the focus to the title of the page once the last entitlement there was to link is linked, for the link that opened the dialog is gone', async ({
    page,
  }) => {
    const { entitlements } = await openFeature(page, LONG_LINKS_FEATURE, [
      createLongLinksFeatureCatalogModel(),
      {
        entitlements: createLongLinkedEntitlementsModel(),
        flags: createLongLinkedFlagsModel(),
      },
    ]);

    await entitlements.linkButton().focus();
    await page.keyboard.press('Enter');
    await expect(entitlements.entitlementField()).toBeFocused();
    await searchAndChoose(page, 'months');
    await entitlements.submitLinkButton().focus();
    await page.keyboard.press('Enter');

    await expect(entitlements.linkDialog()).toBeHidden();
    await expect(entitlements.linkButton()).toHaveCount(0);
    await expect(
      page.getByRole('heading', { level: 1, name: LONG_LINKS_FEATURE.name }),
    ).toBeFocused();
  });

  test('gives the focus to the button that links when an unlink is refused because the link was gone already, and the confirmation is cancelled', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    const { entitlements } = await openFeature(page, WORKSPACES, [model]);

    await entitlements.unlinkButton('Seats').focus();
    await page.keyboard.press('Enter');
    await expect(entitlements.cancelUnlinkButton('Seats')).toBeFocused();
    model.unlinkFeatureFromEntitlement(WORKSPACES.slug, 'seats');
    await updateMswMocks(page, 'featureCatalog', model);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(entitlements.unlinkDialog('Seats')).toContainText(
      'This entitlement is no longer linked to this feature.',
    );
    await expect(entitlements.row('Seats')).toHaveCount(0);
    await entitlements.cancelUnlinkButton('Seats').focus();
    await page.keyboard.press('Enter');

    await expect(entitlements.unlinkDialog('Seats')).toBeHidden();
    await expect(entitlements.linkButton()).toBeFocused();
  });
});

test.describe('a dialog that links, opened by its address', () => {
  test('opens on its picker once what it offers is read, the flags as the entitlements', async ({
    page,
  }) => {
    const { entitlements, flags } = await openFeature(page, BULK_IMPORT);

    await page.goto(flags.linkDialogPath(BULK_IMPORT.slug));
    await expect(flags.flagField()).toBeFocused();

    await page.goto(entitlements.linkDialogPath(BULK_IMPORT.slug));
    await expect(entitlements.entitlementField()).toBeFocused();
  });
});

test.describe('a dialog that links, whose read failed, from the keyboard alone', () => {
  const DOWN = { code: 'UNAVAILABLE', detail: 'It is down.', status: 503 };

  const CASES = [
    {
      name: 'the flags of a Feature',
      operation: 'listFeatureLinkedFlags',
      path: `/catalog/features/${BULK_IMPORT.slug}/link-flag`,
      picker: /^Flag /,
      problem: 'link-feature-flag-problem',
    },
    {
      name: 'the entitlements of a Feature',
      operation: 'listFeatureLinkedEntitlements',
      path: `/catalog/features/${BULK_IMPORT.slug}/link-entitlement`,
      picker: /^Entitlement /,
      problem: 'link-feature-entitlement-problem',
    },
    {
      name: 'the Feature of a flag',
      operation: 'listFeatures',
      path: '/feature-flags/dark-theme-toggle/link-feature',
      picker: /^Feature /,
      problem: 'link-to-feature-problem',
    },
    {
      name: 'the Features of an entitlement',
      operation: 'listFeatures',
      path: '/catalog/entitlements/api-calls/link-feature',
      picker: /^Feature /,
      problem: 'link-to-feature-problem',
    },
  ] as const;

  for (const { name, operation, path, picker, problem } of CASES) {
    test(`puts the focus on the picker once a Retry has read ${name}, for the Retry goes away`, async ({
      page,
    }) => {
      const model = createFeatureLinksCatalogModel();
      model.setNextProblem(operation, DOWN);
      await installFeatureCatalogWorld(page, model);
      await page.goto(path);
      const dialog = page.getByRole('dialog');

      await dialog
        .getByTestId(problem)
        .getByRole('button', { name: 'Retry' })
        .press('Enter');

      await expect(dialog.getByRole('button', { name: picker })).toBeFocused();
      // The focus stays there: nothing takes it back to the dialog a frame later.
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      await expect(dialog.getByRole('button', { name: picker })).toBeFocused();
    });
  }
});

test.describe('the Features of an entitlement, from the keyboard alone', () => {
  test('puts the focus on the first Feature that "Show 2 more features" adds, for the button goes away when it is pressed', async ({
    page,
  }) => {
    await installFeatureCatalogWorld(
      page,
      createSevenLinkedFeaturesCatalogModel(),
      {
        entitlements: createLinkableEntitlementsModel(),
        flags: createLinkableFlagsModel(),
      },
    );
    await page.goto('/catalog/entitlements/seats');
    const card = new LinkedFeaturesCardDriver(page, 'entitlement');
    await expect(card.rows()).toHaveCount(5);

    await card.moreButton().focus();
    await page.keyboard.press('Enter');

    await expect(card.rows()).toHaveCount(7);
    await expect(card.moreButton()).toHaveCount(0);
    // The sixth row is the first the button added.
    await expect(card.rows().nth(5).getByRole('link')).toBeFocused();
  });
});

test.describe('the Feature of a flag, from the keyboard alone', () => {
  test('links a Feature with a role, changes the role and unlinks, with the focus where it belongs after each', async ({
    page,
  }) => {
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await page.goto('/feature-flags/dark-theme-toggle');
    const card = new FlagFeatureLinkDriver(page);
    const writes = recordWrites(page, FLAG_LINKS);

    await card.linkButton().focus();
    await page.keyboard.press('Enter');
    await expect(card.featureField()).toBeFocused();
    await expectFocusTrapped(page, card.linkDialog());
    await card.featureField().focus();
    await page.keyboard.press('Enter');
    await expect(card.searchField()).toBeFocused();
    await page.keyboard.type('bulk');
    await expect(page.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(card.featureField()).toContainText('Bulk import');
    // The list closes and gives the focus back to its field before the next stop is asked for.
    await expect(card.featureField()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(card.roleSelect()).toBeFocused();
    await page.keyboard.press('Enter');
    await page.getByRole('option', { name: 'Gating', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(card.roleSelect()).toContainText('Gating');
    await expect(card.roleSelect()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(
      card.linkDialog().getByRole('button', { name: 'Cancel' }),
    ).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(card.submitLinkButton()).toBeFocused();
    await page.keyboard.press('Enter');

    await expectToast(page, 'Linked to Bulk import');
    await expect(card.linkDialog()).toHaveCount(0);
    // The link that opened the dialog is gone, so the focus is on the title of the page.
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();

    await card.roleTrigger('Dark theme toggle').focus();
    await page.keyboard.press('Enter');
    const editor = card.inline().editor('Edit the role of Dark theme toggle');
    await editor
      .getByRole('group')
      .getByRole('button', { name: 'Rollout', exact: true })
      .focus();
    await page.keyboard.press('Enter');
    await expect(editor).toBeHidden();
    await expect(card.roleTrigger('Dark theme toggle')).toHaveText('Rollout');
    await expect(card.roleTrigger('Dark theme toggle')).toBeFocused();

    await card.unlinkButton('Bulk import').focus();
    await page.keyboard.press('Enter');
    await expect(card.cancelUnlinkButton('Bulk import')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card.unlinkDialog('Bulk import')).toBeHidden();
    await expect(card.unlinkButton('Bulk import')).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(card.cancelUnlinkButton('Bulk import')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(card.confirmUnlinkButton('Bulk import')).toBeFocused();
    await page.keyboard.press('Enter');

    await expectToast(page, 'Unlinked from Bulk import');
    // The row that had the focus is gone: it is on the link that offers another Feature.
    await expect(card.linkButton()).toBeFocused();
    expect(writes.map(({ method }) => method)).toEqual([
      'PUT',
      'PUT',
      'DELETE',
    ]);
  });
});

test.describe('leaving what the pages of a flag and of an entitlement open, from the keyboard alone', () => {
  const PAGES = [
    {
      kind: 'flag',
      object: 'flag',
      path: '/feature-flags/dark-theme-toggle',
      served: '/feature-flags/new-checkout-flow',
      feature: 'New checkout',
      unlink: () => ['new-checkout', 'new-checkout-flow'] as const,
      refusal: 'This flag is no longer linked to the feature “New checkout”.',
    },
    {
      kind: 'entitlement',
      object: 'entitlement',
      path: '/catalog/entitlements/seats',
      served: '/catalog/entitlements/seats',
      feature: 'Team workspaces',
      unlink: () => ['team-workspaces', 'seats'] as const,
      refusal:
        'This entitlement is no longer linked to the feature “Team workspaces”.',
    },
  ] as const;

  for (const {
    kind,
    object,
    path,
    served,
    feature,
    unlink,
    refusal,
  } of PAGES) {
    test(`holds the focus in the dialog of the ${object}, and gives it back to the button on Escape and on Cancel`, async ({
      page,
    }) => {
      await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
      await page.goto(path);
      const card = new ObjectFeatureLinkDriver(page, kind);

      await card.linkButton().focus();
      await page.keyboard.press('Enter');
      await expect(card.featureField()).toBeFocused();
      await expectFocusTrapped(page, card.linkDialog());
      await page.keyboard.press('Escape');
      await expect(card.linkDialog()).toHaveCount(0);
      await expect(card.linkButton()).toBeFocused();

      await page.keyboard.press('Enter');
      await expect(card.featureField()).toBeFocused();
      await card
        .linkDialog()
        .getByRole('button', { name: 'Cancel' })
        .press('Enter');
      await expect(card.linkDialog()).toHaveCount(0);
      await expect(card.linkButton()).toBeFocused();
    });

    test(`gives the focus to the button that links when an unlink of the ${object} is refused because the link was gone already, and the confirmation is cancelled`, async ({
      page,
    }) => {
      const model = createFeatureLinksCatalogModel();
      await installFeatureCatalogWorld(page, model);
      await page.goto(served);
      const card = new ObjectFeatureLinkDriver(page, kind);
      await card.expectNames([feature]);

      // Another person unlinks it after this page read it.
      const [from, what] = unlink();
      if (kind === 'flag') {
        model.unlinkFeatureFromFlag(from, what);
      } else {
        model.unlinkFeatureFromEntitlement(from, what);
      }
      await updateMswMocks(page, 'featureCatalog', model);
      await card.unlinkButton(feature).focus();
      await page.keyboard.press('Enter');
      await expect(card.cancelUnlinkButton(feature)).toBeFocused();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(card.unlinkDialog(feature)).toContainText(refusal);
      // The focus is still on the button pressed, so Escape is the next thing to do.
      await expect(card.confirmUnlinkButton(feature)).toBeFocused();
      await page.keyboard.press('Escape');

      await expect(card.unlinkDialog(feature)).toHaveCount(0);
      await expect(card.empty()).toBeVisible();
      await expect(card.linkButton()).toBeFocused();
    });
  }
});

test.describe('the links of an entitlement to Features, from the keyboard alone', () => {
  test('links a Feature and unlinks it, with the focus where it belongs after each', async ({
    page,
  }) => {
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await page.goto('/catalog/entitlements/api-calls');
    const card = new ObjectFeatureLinkDriver(page, 'entitlement');
    const writes = recordWrites(page, ENTITLEMENT_LINKS);

    await card.linkButton().focus();
    await page.keyboard.press('Enter');
    await expect(card.featureField()).toBeFocused();
    await expectFocusTrapped(page, card.linkDialog());
    await card.featureField().focus();
    await page.keyboard.press('Enter');
    await expect(card.searchField()).toBeFocused();
    await page.keyboard.type('bulk');
    await expect(page.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(card.featureField()).toContainText('Bulk import');
    await expect(card.featureField()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(
      card.linkDialog().getByRole('button', { name: 'Cancel' }),
    ).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(card.submitLinkButton()).toBeFocused();
    await page.keyboard.press('Enter');

    await expectToast(page, 'Linked to Bulk import');
    await expect(card.linkDialog()).toHaveCount(0);
    await expect(card.linkButton()).toBeFocused();

    await card.unlinkButton('Bulk import').focus();
    await page.keyboard.press('Enter');
    await expect(card.cancelUnlinkButton('Bulk import')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card.unlinkDialog('Bulk import')).toBeHidden();
    await expect(card.unlinkButton('Bulk import')).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(card.cancelUnlinkButton('Bulk import')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(card.confirmUnlinkButton('Bulk import')).toBeFocused();
    await page.keyboard.press('Enter');

    await expectToast(page, 'Unlinked from Bulk import');
    // The row that had the focus is gone: it is on the link that offers another Feature.
    await expect(card.linkButton()).toBeFocused();
    expect(writes.map(({ method }) => method)).toEqual(['PUT', 'DELETE']);
  });
});
