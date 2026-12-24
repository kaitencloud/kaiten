import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { holdRequests } from '../_support/assertions/requests';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFlagDetailDriver } from '../_support/drivers/feature-flag-detail.driver';
import { FeatureFlagLinksDriver } from '../_support/drivers/feature-flag-links.driver';
import { FlagFeatureLinkDriver } from '../_support/drivers/flag-feature-link.driver';
import { updateMswMocks } from '../_support/mocks/install-app-mocks';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import { LINKED_FEATURES } from './feature-catalog.links-world';
import { createFeatureLinksCatalogModel } from './feature-catalog.scenarios';

// The card of the Feature a flag serves, on the Overview of the flag's page: what it shows, and
// the link managed from there (made through a dialog with an address of its own, its role changed
// in place, ended after a confirmation), each read back on the page of the Feature and in its
// timeline. It lives in this folder, with the world of the links, because it spans two objects: the
// flag and the Feature linked to it, which the model of the Features and the model of the flags
// serve together. The flag `new-checkout-flow` serves New checkout (BETA) with the role Gating;
// `dark-theme-toggle` serves no Feature.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const FEATURES = /^\/api\/features(\?.*)?$/;
const LINK_WRITES = /^\/api\/features\/[^/]+\/feature-flags(\/.*)?$/;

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

/** The page of the Feature `name`, reached inside the session by its link on the flag's card. */
async function followToFeature(
  page: Parameters<typeof installFeatureCatalogWorld>[0],
  card: FlagFeatureLinkDriver,
  name: string,
) {
  const features = new FeatureCatalogDriver(page);
  await card.link(name).click();
  await features.expectPageLoaded(name);

  return { features, flags: new FeatureFlagLinksDriver(page) };
}

test.describe('the Feature on the page of a flag', () => {
  test('names the Feature the flag serves with its stage, and describes the card', async ({
    page,
  }) => {
    const card = await openFlag(page, 'new-checkout-flow', 'New checkout flow');

    await card.expectNames(['New checkout']);
    await expect(card.stage('New checkout')).toHaveAttribute(
      'data-stage',
      'BETA',
    );
    await expect(card.stage('New checkout')).toHaveText('Beta');
    await expect(card.card()).toContainText(
      'The feature this flag releases to customers.',
    );
    await expect(card.link('New checkout')).toHaveAttribute(
      'href',
      '/catalog/features/new-checkout',
    );
    await expect(card.roleTrigger('New checkout flow')).toHaveText('Gating');
    await expect(card.unlinkButton('New checkout')).toBeVisible();
    // A flag serves one Feature: there is nothing to link.
    await expect(card.linkButton()).toHaveCount(0);
  });

  test('asks only for the Features of this flag, once, and writes nothing', async ({
    page,
  }) => {
    const reads = recordWrites(page, FEATURES, ['GET']);
    const writes = recordWrites(page, LINK_WRITES);
    const card = await openFlag(page, 'new-checkout-flow', 'New checkout flow');
    await card.expectNames(['New checkout']);

    expect(reads).toEqual([
      expect.objectContaining({ search: '?flag=new-checkout-flow&limit=200' }),
    ]);
    expect(writes).toEqual([]);
    // The role and the unlink are all the card acts with.
    await expect(card.card().getByRole('button')).toHaveCount(2);
  });

  test('opens the page of the Feature from its name', async ({ page }) => {
    const card = await openFlag(page, 'new-checkout-flow', 'New checkout flow');
    const features = new FeatureCatalogDriver(page);

    await card.link('New checkout').click();

    await expect(page).toHaveURL('/catalog/features/new-checkout');
    await features.expectPageLoaded('New checkout');
  });

  test('says a flag that serves no Feature serves none', async ({ page }) => {
    const card = await openFlag(page, 'dark-theme-toggle', 'Dark theme toggle');

    await expect(card.empty()).toHaveText('This flag releases no feature.');
    await expect(card.rows()).toHaveCount(0);
    await expect(card.linkButton()).toHaveAttribute(
      'href',
      card.linkDialogPath('dark-theme-toggle'),
    );
  });

  test('stops showing the Feature once the link is ended from the page of the Feature', async ({
    page,
  }) => {
    const card = await openFlag(page, 'new-checkout-flow', 'New checkout flow');
    const features = new FeatureCatalogDriver(page);
    const flags = new FeatureFlagLinksDriver(page);
    await card.expectNames(['New checkout']);

    // The page of the Feature is reached inside the same session, so what the flag's page read stays in
    // the cache: it must not be shown again as it was.
    await card.link('New checkout').click();
    await features.expectPageLoaded('New checkout');
    await flags.openUnlinkDialog('New checkout flow');
    await flags.confirmUnlinkButton('New checkout flow').click();
    await expectToast(page, 'Unlinked from New checkout flow');
    await expect(flags.row('New checkout flow')).toHaveCount(0);

    await page.goBack();

    await expect(page).toHaveURL('/feature-flags/new-checkout-flow');
    await expect(card.empty()).toHaveText('This flag releases no feature.');
    await expect(card.rows()).toHaveCount(0);
  });

  test('shows the Feature a flag was just linked to, from the page of the Feature', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const flags = new FeatureFlagLinksDriver(page);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await features.gotoFeature(
      LINKED_FEATURES.endedLinks.slug,
      LINKED_FEATURES.endedLinks.name,
    );

    await flags.openLinkDialog();
    await flags.chooseFlag('dark', /Dark theme toggle/);
    await flags.submitLinkButton().click();
    await expect(flags.row('Dark theme toggle')).toBeVisible();

    await flags.flagLink('Dark theme toggle').click();
    await expect(page).toHaveURL('/feature-flags/dark-theme-toggle');
    const card = new FlagFeatureLinkDriver(page);

    await card.expectNames(['Bulk import']);
    await expect(card.stage('Bulk import')).toHaveAttribute('data-stage', 'GA');
  });

  test('says a session that may not list Features may not, and asks for nothing', async ({
    page,
  }) => {
    const reads = recordWrites(page, FEATURES, ['GET']);
    await signInWithScopes(page, ['read:feature_flags']);
    const card = await openFlag(page, 'new-checkout-flow', 'New checkout flow');

    await expect(card.needsScope()).toHaveText(
      'Showing the feature of this flag needs the read:features scope, which your session does not hold.',
    );
    await expect(card.rows()).toHaveCount(0);
    await expect(card.linkButton()).toHaveCount(0);
    expect(reads).toEqual([]);
  });

  test('keeps the page whole when the read of the Features fails, and reads again on a retry', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('listFeatures', {
      code: 'UNAVAILABLE',
      detail: 'Features are down.',
      status: 503,
    });
    const flag = new FeatureFlagDetailDriver(page);
    await installFeatureCatalogWorld(page, model);
    await flag.goto('new-checkout-flow');
    await flag.expectLoaded('New checkout flow');
    const card = new FlagFeatureLinkDriver(page);

    await expect(card.problem()).toContainText('Features are down.');
    await expect(card.linkButton()).toHaveCount(0);
    // The rest of the page is there.
    await expect(page.getByText('General Information')).toBeVisible();

    await card.problem().getByRole('button', { name: 'Retry' }).click();

    await card.expectNames(['New checkout']);
  });
});

test.describe('the link of a flag, managed from its page', () => {
  test('links a Feature with a role, which the card, the page of the Feature and its timeline then show', async ({
    page,
  }) => {
    const writes = recordWrites(page, LINK_WRITES);
    const card = await openFlag(page, 'dark-theme-toggle', 'Dark theme toggle');

    await card.openLinkDialog();
    await expect(page).toHaveURL(card.linkDialogPath('dark-theme-toggle'));
    await card.chooseFeature('bulk', 'Bulk import · Generally available');
    await card.chooseRoleInDialog('Kill switch');
    await card.submitLinkButton().click();

    await expectToast(page, 'Linked to Bulk import');
    await expect(card.linkDialog()).toHaveCount(0);
    await expect(page).toHaveURL('/feature-flags/dark-theme-toggle');
    await card.expectNames(['Bulk import']);
    await expect(card.roleTrigger('Dark theme toggle')).toHaveText(
      'Kill switch',
    );
    await expect(card.linkButton()).toHaveCount(0);
    expect(writes).toEqual([
      expect.objectContaining({
        body: { role: 'KILL_SWITCH' },
        method: 'PUT',
        pathname: '/api/features/bulk-import/feature-flags/dark-theme-toggle',
      }),
    ]);

    const { features, flags } = await followToFeature(
      page,
      card,
      'Bulk import',
    );
    await expect(flags.row('Dark theme toggle')).toContainText('Kill switch');
    await expect(features.entries().first()).toContainText(
      'Linked to feature flag Dark theme toggle as Kill switch',
    );
  });

  test('offers the Features that are not archived, by name with their stage, without reading them before the dialog opens', async ({
    page,
  }) => {
    const reads = recordWrites(page, FEATURES, ['GET']);
    const card = await openFlag(page, 'dark-theme-toggle', 'Dark theme toggle');
    await expect(card.linkButton()).toBeVisible();
    expect(reads.map((read) => read.search)).toEqual([
      '?flag=dark-theme-toggle&limit=200',
    ]);

    await card.openLinkDialog();
    await card.featureField().click();

    // In the order of their names, whatever their stage.
    await expect(page.getByRole('option')).toHaveText([
      'AI summaries · Alpha',
      'Audit log · Generally available',
      'Bulk import · Generally available',
      'CSV export · Generally available',
      'Dark mode · Planned',
      'Dashboard widgets · Beta',
      'Legacy XML export · Deprecated',
      'New checkout · Beta',
      'Role-based access control with custom roles, per-project permissions and delegated administration · Beta',
      'Saved views · Planned',
      'Scheduled reports · Planned',
      'Single sign-on · Beta',
      'Team workspaces · Generally available',
    ]);
    // Slack digest is archived.
    await expect(
      page.getByRole('option', { name: /Slack digest/ }),
    ).toHaveCount(0);
  });

  test('changes the role where it is shown, which the page of the Feature and its timeline then show', async ({
    page,
  }) => {
    const card = await openFlag(page, 'new-checkout-flow', 'New checkout flow');

    await card.changeRole('New checkout flow', 'Rollout');

    await expectToast(page, 'Change saved: Role');
    await expect(card.roleTrigger('New checkout flow')).toHaveText('Rollout');
    const { features, flags } = await followToFeature(
      page,
      card,
      'New checkout',
    );
    await expect(flags.row('New checkout flow')).toContainText('Rollout');
    await expect(features.entries().first()).toContainText(
      'Role on feature flag New checkout flow changed from Gating to Rollout',
    );
  });

  test('unlinks after a confirmation, offers to link again, and the page of the Feature keeps the link in its history', async ({
    page,
  }) => {
    const card = await openFlag(page, 'new-checkout-flow', 'New checkout flow');
    const features = new FeatureCatalogDriver(page);
    const flags = new FeatureFlagLinksDriver(page);
    // The page of the Feature was read before the write: it must not be shown again as it was.
    await card.link('New checkout').click();
    await features.expectPageLoaded('New checkout');
    await page.goBack();
    await card.expectNames(['New checkout']);

    await card.openUnlinkDialog('New checkout');
    await card.confirmUnlinkButton('New checkout').click();

    await expectToast(page, 'Unlinked from New checkout');
    await expect(card.empty()).toHaveText('This flag releases no feature.');
    await expect(card.linkButton()).toBeVisible();
    await expect(card.linkButton()).toBeFocused();

    await page.goForward();
    await features.expectPageLoaded('New checkout');
    await expect(flags.row('Checkout rollout')).toBeVisible();
    await expect(flags.row('New checkout flow')).toHaveCount(0);
    await expect(features.entries().first()).toContainText(
      'Unlinked from feature flag New checkout flow (role: Gating)',
    );
  });

  test('holds the confirmation while the unlink is out, so that the refusal that comes is read in it', async ({
    page,
  }) => {
    const held = await holdRequests(page, {
      methods: ['DELETE'],
      pathname: LINK_WRITES,
    });
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('unlinkFeatureFromFlag', {
      code: 'UnlinkFeatureFromFlag.NotFound',
      detail: 'Feature "new-checkout" not found',
      status: 404,
    });
    const flag = new FeatureFlagDetailDriver(page);
    await installFeatureCatalogWorld(page, model);
    await flag.goto('new-checkout-flow');
    await flag.expectLoaded('New checkout flow');
    const card = new FlagFeatureLinkDriver(page);

    await card.openUnlinkDialog('New checkout');
    await card.confirmUnlinkButton('New checkout').press('Enter');
    await expect.poll(() => held.reached()).toBe(1);

    await expect(card.cancelUnlinkButton('New checkout')).toBeDisabled();
    await expect(card.confirmUnlinkButton('New checkout')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card.unlinkDialog('New checkout')).toBeVisible();

    await held.release();

    await expect(card.unlinkDialog('New checkout')).toContainText(
      'The feature “New checkout” no longer exists.',
    );
    await expect(card.cancelUnlinkButton('New checkout')).toBeEnabled();
  });

  test('names the Feature in the refusal of a role, since the page is not its own', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('linkFeatureToFlag', {
      code: 'LinkFeatureToFlag.NotFound',
      detail: 'Feature "new-checkout" not found',
      status: 404,
    });
    const flag = new FeatureFlagDetailDriver(page);
    await installFeatureCatalogWorld(page, model);
    await flag.goto('new-checkout-flow');
    await flag.expectLoaded('New checkout flow');
    const card = new FlagFeatureLinkDriver(page);

    await card.changeRole('New checkout flow', 'Rollout');

    await expectToast(page, 'The feature “New checkout” no longer exists.');
    await expect(card.roleTrigger('New checkout flow')).toHaveText('Gating');
  });

  test('keeps the focus in the card when a refused role shows that the flag now serves another Feature', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    const flag = new FeatureFlagDetailDriver(page);
    await installFeatureCatalogWorld(page, model);
    await flag.goto('new-checkout-flow');
    await flag.expectLoaded('New checkout flow');
    const card = new FlagFeatureLinkDriver(page);
    await expect(card.roleTrigger('New checkout flow')).toHaveText('Gating');

    // Another person moves the flag to Bulk import after this page read it.
    model.unlinkFeatureFromFlag('new-checkout', 'new-checkout-flow');
    model.linkFeatureToFlag('bulk-import', 'new-checkout-flow');
    await updateMswMocks(page, 'featureCatalog', model);
    await card.changeRole('New checkout flow', 'Rollout');

    await expectToast(
      page,
      'This flag already serves the feature “Bulk import”.',
    );
    await card.expectNames(['Bulk import']);
    // The row that held the editor is gone: the focus stays where the person was.
    await expect(
      card.card().getByRole('group', { name: 'Feature' }),
    ).toBeFocused();
  });

  test('shows a session that may only read the role as text, and offers it nothing', async ({
    page,
  }) => {
    const writes = recordWrites(page, LINK_WRITES);
    await signInWithScopes(page, SESSION_SCOPES.featuresReaderOfLinks);
    const card = await openFlag(page, 'new-checkout-flow', 'New checkout flow');

    await expect(card.card().getByText('Gating')).toBeVisible();
    await expect(card.card().getByRole('button')).toHaveCount(0);
    await expect(card.linkButton()).toHaveCount(0);
    expect(writes).toEqual([]);
  });
});
