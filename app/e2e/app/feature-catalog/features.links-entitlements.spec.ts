import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureEntitlementLinksDriver } from '../_support/drivers/feature-entitlement-links.driver';
import {
  installAiCapability,
  installFlagEvaluations,
} from '../_support/mocks/install-app-mocks';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { createFeatureLinksCatalogModel } from './feature-catalog.scenarios';
import { LINKED_FEATURES } from './feature-catalog.links-world';

// The card of the entitlements on the page of a Feature: what each link shows, an entitlement linked
// and its row and its entry in the timeline, a combined entitlement the picker does not offer, a
// refusal kept in the dialog, an unlink after its confirmation, and the links that ended behind the
// switch. The model answers as the API does.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const LINKS = /^\/api\/features\/[^/]+\/entitlements(\/.*)?$/;

const WORKSPACES = LINKED_FEATURES.entitlementsOnly;
const IMPORT = LINKED_FEATURES.endedLinks;

// The model is the answer the page gets once it is installed: a refusal is armed on it before.
async function openFeature(
  page: Parameters<typeof installFeatureCatalogWorld>[0],
  feature: { name: string; slug: string },
  model = createFeatureLinksCatalogModel(),
) {
  const features = new FeatureCatalogDriver(page);
  const entitlements = new FeatureEntitlementLinksDriver(page);
  await installFeatureCatalogWorld(page, model);
  await features.gotoFeature(feature.slug, feature.name);

  return { entitlements, features };
}

test.describe('the entitlements of a Feature', () => {
  test('lists each entitlement with its type and when it was linked, the newest link first', async ({
    page,
  }) => {
    const { entitlements } = await openFeature(page, WORKSPACES);

    await entitlements.expectNames([
      'Audit retention',
      'Single sign-on',
      'Seats',
    ]);
    expect(await entitlements.cells('Seats')).toEqual([
      'Seats seats',
      'Number',
      'Jan 5, 2026',
      'Unlink',
    ]);
    expect((await entitlements.cells('Single sign-on'))[1]).toBe('Boolean');
    expect((await entitlements.cells('Audit retention'))[1]).toBe('Config');
    await expect(entitlements.entitlementLink('Seats')).toHaveAttribute(
      'href',
      '/catalog/entitlements/seats',
    );
  });

  test('links an entitlement, shows its row and records the link in the timeline', async ({
    page,
  }) => {
    const { entitlements, features } = await openFeature(page, WORKSPACES);
    const writes = recordWrites(page, LINKS);
    await features.expectEntryCount(5);

    await entitlements.openLinkDialog();
    await expect(page).toHaveURL(entitlements.linkDialogPath(WORKSPACES.slug));
    // The dialog opens on its picker, the one field it asks.
    await expect(entitlements.entitlementField()).toBeFocused();
    await entitlements.chooseEntitlement('import', /Import rows/);
    await entitlements.submitLinkButton().click();

    await expectToast(page, 'Linked to Import rows');
    await expect(entitlements.linkDialog()).toBeHidden();
    await expect(page).toHaveURL(`/catalog/features/${WORKSPACES.slug}`);
    expect(writes).toEqual([
      {
        body: null,
        method: 'PUT',
        pathname: '/api/features/team-workspaces/entitlements/import-rows',
      },
    ]);
    expect((await entitlements.cells('Import rows'))[1]).toBe('Number');
    await features.expectEntryCount(6);
    expect((await features.entryTexts())[0]).toContain(
      'Linked to entitlement Import rows',
    );
  });

  test('offers the entitlements that can be linked: not the ones the Feature has, not a combined one, not an AI credit one while AI is off', async ({
    page,
  }) => {
    const { entitlements } = await openFeature(page, WORKSPACES);

    await entitlements.openLinkDialog();
    await entitlements.entitlementField().click();

    // In the order of their names, not in the order the API answers.
    await expect(page.getByRole('option')).toHaveText([
      'API calls (api-calls)',
      'Import rows (import-rows)',
    ]);
    // Linked to this Feature already.
    await expect(page.getByRole('option', { name: /Seats/ })).toHaveCount(0);
    await expect(
      page.getByRole('option', { name: /Single sign-on/ }),
    ).toHaveCount(0);
    // Combined: it is never granted, and the API refuses a link to it.
    await expect(page.getByRole('option', { name: /Total usage/ })).toHaveCount(
      0,
    );
    // AI is off for the organization: the API does not list its credits, and the picker does not
    // offer them.
    await expect(page.getByRole('option', { name: /AI credits/ })).toHaveCount(
      0,
    );
  });

  test('offers the AI credit entitlement once AI is available to the organization', async ({
    page,
  }) => {
    await installAiCapability(page, true);
    await installFlagEvaluations(page, { 'ai-credits': true });
    const { entitlements } = await openFeature(page, WORKSPACES);

    await entitlements.openLinkDialog();
    await entitlements.entitlementField().click();

    await expect(
      page.getByRole('option', { name: /AI credits/ }),
    ).toBeVisible();
  });

  test('keeps a refusal of the API in the dialog, in the console words, and sends another entitlement from the same dialog', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    // A refusal no field is to blame for. (An AI credit entitlement while AI is off never gets this
    // far: the console's own AI gate stops the request before it is sent.)
    model.setNextProblem('linkFeatureToEntitlement', {
      code: 'LinkFeatureToEntitlement.NotFound',
      detail: 'Feature "team-workspaces" not found',
      status: 404,
    });
    const { entitlements } = await openFeature(page, WORKSPACES, model);

    await entitlements.openLinkDialog();
    await entitlements.chooseEntitlement('api', /API calls/);
    await entitlements.submitLinkButton().click();

    await expect(entitlements.linkDialog()).toContainText(
      'This feature no longer exists.',
    );
    await expect(entitlements.linkDialog()).not.toContainText(
      '"team-workspaces"',
    );
    await expect(entitlements.linkDialog()).toBeVisible();
    await expect(entitlements.row('API calls')).toHaveCount(0);

    await entitlements.chooseEntitlement('import', /Import rows/);
    await entitlements.submitLinkButton().click();
    await expect(entitlements.row('Import rows')).toBeVisible();
    await expect(entitlements.linkDialog()).toBeHidden();
  });

  test('unlinks an entitlement after a confirmation that says the link stays in the history, and the focus goes to the button that links', async ({
    page,
  }) => {
    const { entitlements, features } = await openFeature(page, WORKSPACES);
    const writes = recordWrites(page, LINKS);

    const dialog = await entitlements.openUnlinkDialog('Seats');
    await expect(dialog).toContainText(
      'The link ends. It stays in the history of this feature',
    );
    await entitlements.cancelUnlinkButton('Seats').click();
    await expect(dialog).toBeHidden();
    // The focus is back on the button that asked.
    await expect(entitlements.unlinkButton('Seats')).toBeFocused();
    expect(writes).toEqual([]);

    await entitlements.unlinkButton('Seats').press('Enter');
    await expect(dialog).toBeVisible();
    await entitlements.confirmUnlinkButton('Seats').focus();
    await page.keyboard.press('Enter');

    await expectToast(page, 'Unlinked from Seats');
    await expect(entitlements.row('Seats')).toHaveCount(0);
    expect(writes).toEqual([
      {
        body: null,
        method: 'DELETE',
        pathname: '/api/features/team-workspaces/entitlements/seats',
      },
    ]);
    // The row that held the focus is gone: it is on the button of the card that links.
    await expect(entitlements.linkButton()).toBeFocused();
    expect((await features.entryTexts())[0]).toContain(
      'Unlinked from entitlement Seats',
    );
  });

  test('shows the links that ended, after the live ones and muted, only when asked', async ({
    page,
  }) => {
    const { entitlements } = await openFeature(page, IMPORT);

    // Every link of this Feature to an entitlement has ended: nothing is live.
    await expect(entitlements.empty()).toBeVisible();
    await entitlements.showEnded();

    await entitlements.expectNames(['Import rows', 'Import quota']);
    // The entitlement is deleted: its name is plain text, and the link says why it ended.
    await expect(entitlements.entitlementLink('Import quota')).toHaveCount(0);
    expect(await entitlements.cells('Import quota')).toEqual([
      'Import quota import-quota',
      '—',
      'Jan 22, 2026 Entitlement deleted Feb 26, 2026',
      '',
    ]);
    // The entitlement exists still: its page is one click away.
    expect(await entitlements.cells('Import rows')).toEqual([
      'Import rows import-rows',
      '—',
      'Feb 10, 2026 Unlinked Mar 5, 2026',
      '',
    ]);
    await expect(entitlements.entitlementLink('Import rows')).toHaveAttribute(
      'href',
      '/catalog/entitlements/import-rows',
    );
    await expect(entitlements.unlinkButton('Import rows')).toHaveCount(0);

    await entitlements.showEnded(false);
    await expect(entitlements.empty()).toBeVisible();
  });
});

test.describe('the links of the timeline to entitlements', () => {
  const nameOfEntry = (features: FeatureCatalogDriver, sentence: string) =>
    features.entryLinks(features.entries().filter({ hasText: sentence }));

  test('leads from the name of an entitlement to its page', async ({
    page,
  }) => {
    const { features } = await openFeature(page, IMPORT);
    const link = nameOfEntry(features, 'Unlinked from entitlement Import rows');

    // The entitlement was unlinked and exists still, so its name is a link, and only its name.
    await expect(link).toHaveText('Import rows');
    await expect(link).toHaveAttribute(
      'href',
      '/catalog/entitlements/import-rows',
    );
    await link.click();

    await expect(page).toHaveURL('/catalog/entitlements/import-rows');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Import rows' }),
    ).toBeVisible();
  });

  test('writes the name of a deleted entitlement as plain text, on each of its entries', async ({
    page,
  }) => {
    const { features } = await openFeature(page, IMPORT);
    const entries = features.entries().filter({ hasText: 'Import quota' });

    await expect(entries).not.toHaveCount(0);
    await expect(features.entryLinks(entries)).toHaveCount(0);
  });
});
