import type { Page } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { expectFocusTrapped } from '../_support/assertions/focus';
import {
  delayRequests,
  holdRequests,
  refuseRequests,
} from '../_support/assertions/requests';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureEntitlementLinksDriver } from '../_support/drivers/feature-entitlement-links.driver';
import { FeatureFlagLinksDriver } from '../_support/drivers/feature-flag-links.driver';
import { FeatureReleaseLinksDriver } from '../_support/drivers/feature-release-links.driver';
import { ObjectFeatureLinkDriver } from '../_support/drivers/object-feature-link.driver';
import { updateMswMocks } from '../_support/mocks/install-app-mocks';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import { LINKED_FEATURES } from '../feature-catalog/feature-catalog.links-world';
import { createFeatureLinksCatalogModel } from '../feature-catalog/feature-catalog.scenarios';

// The links of a Feature to Releases without a mouse, from the page of the Feature and from the page
// of the Release: a link made and ended from the keyboard alone, and where the focus is after each
// dialog closes, after a row goes and after the last one does. Back on the control that opened the
// dialog; when that control is gone, on the title of the page; after a row, on the button of the
// card that links, or on the switch of the ended links when the card offers none. And the two
// "Retry" of the three cards of a Feature's page, of the toolbar and of the links that could not be
// read, which go away once the read they ask for succeeds.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const CHECKOUT = LINKED_FEATURES.severalFlags;
// Linked to v1.6.0 and v1.4.0; v1.5.0-rc1 and v1.3.0 are free.
const BULK_IMPORT = LINKED_FEATURES.endedLinks;
const RELEASE_LINKS = /^\/api\/features\/[^/]+\/releases(\/.*)?$/;

async function openFeature(
  page: Page,
  feature: { name: string; slug: string },
  model = createFeatureLinksCatalogModel(),
) {
  const features = new FeatureCatalogDriver(page);
  await installFeatureCatalogWorld(page, model);
  await features.gotoFeature(feature.slug, feature.name);

  return new FeatureReleaseLinksDriver(page);
}

async function openRelease(
  page: Page,
  slug: string,
  model = createFeatureLinksCatalogModel(),
) {
  await installFeatureCatalogWorld(page, model);
  await page.goto(`/releases/${slug}`);

  return new ObjectFeatureLinkDriver(page, 'release');
}

/** New checkout, linked to the releases given by their slugs. */
function modelLinkingCheckoutTo(...releases: string[]) {
  const model = createFeatureLinksCatalogModel();
  for (const release of releases) {
    model.linkFeatureToRelease(CHECKOUT.slug, release);
  }

  return model;
}

/**
 * From the picker that has the focus: Enter opens its list, the search field takes the focus, the
 * text narrows the list to one option, and the arrow and Enter choose it.
 */
async function searchAndChoose(page: Page, placeholder: string, text: string) {
  await page.keyboard.press('Enter');
  await expect(page.getByPlaceholder(placeholder)).toBeFocused();
  await page.keyboard.type(text);
  await expect(page.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
}

test.describe('the releases of a Feature, from the keyboard alone', () => {
  test('links a release: the dialog opens on its picker, holds the focus, and gives it back to the button', async ({
    page,
  }) => {
    const releases = await openFeature(page, BULK_IMPORT);
    const writes = recordWrites(page, RELEASE_LINKS);

    await releases.linkButton().focus();
    await page.keyboard.press('Enter');
    await expect(releases.releaseField()).toBeFocused();
    await expectFocusTrapped(page, releases.linkDialog());
    await releases.releaseField().focus();
    await searchAndChoose(page, 'Search by version', '1.5');
    await expect(releases.releaseField()).toContainText('v1.5.0-rc1');
    await expect(releases.releaseField()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(
      releases.linkDialog().getByRole('button', { name: 'Cancel' }),
    ).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(releases.submitLinkButton()).toBeFocused();
    await page.keyboard.press('Enter');

    await expectToast(page, 'Linked to v1.5.0-rc1');
    await expect(releases.linkDialog()).toBeHidden();
    await expect(releases.row('v1.5.0-rc1')).toBeVisible();
    await expect(releases.linkButton()).toBeFocused();
    expect(writes.map(({ method }) => method)).toEqual(['PUT']);
  });

  test('gives the focus back to the button on Escape and on Cancel', async ({
    page,
  }) => {
    const releases = await openFeature(page, BULK_IMPORT);

    await releases.linkButton().focus();
    await page.keyboard.press('Enter');
    await expect(releases.releaseField()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(releases.linkDialog()).toBeHidden();
    await expect(releases.linkButton()).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(releases.releaseField()).toBeFocused();
    await releases
      .linkDialog()
      .getByRole('button', { name: 'Cancel' })
      .press('Enter');
    await expect(releases.linkDialog()).toBeHidden();
    await expect(releases.linkButton()).toBeFocused();
  });

  test('gives the focus to the title of the page once the last release there was to link is linked, for the link that opened the dialog is gone', async ({
    page,
  }) => {
    const releases = await openFeature(
      page,
      CHECKOUT,
      modelLinkingCheckoutTo('release-1-3-0', 'release-1-4-0', 'release-1-6-0'),
    );

    await releases.linkButton().focus();
    await page.keyboard.press('Enter');
    await expect(releases.releaseField()).toBeFocused();
    await searchAndChoose(page, 'Search by version', '1.5');
    await releases.submitLinkButton().press('Enter');

    await expect(releases.linkDialog()).toBeHidden();
    await expect(releases.linkButton()).toHaveCount(0);
    await expect(
      page.getByRole('heading', { level: 1, name: CHECKOUT.name }),
    ).toBeFocused();
  });

  test('unlinks a release: Escape keeps its button, and a confirmed unlink gives the focus to the button that links, after one row as after the last', async ({
    page,
  }) => {
    const releases = await openFeature(page, BULK_IMPORT);

    await releases.unlinkButton('v1.6.0').focus();
    await page.keyboard.press('Enter');
    await expect(releases.cancelUnlinkButton('v1.6.0')).toBeFocused();
    await expectFocusTrapped(page, releases.unlinkDialog('v1.6.0'));
    await page.keyboard.press('Escape');
    await expect(releases.unlinkDialog('v1.6.0')).toBeHidden();
    await expect(releases.unlinkButton('v1.6.0')).toBeFocused();

    for (const version of ['v1.6.0', 'v1.4.0']) {
      await releases.unlinkButton(version).focus();
      await page.keyboard.press('Enter');
      await expect(releases.cancelUnlinkButton(version)).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(releases.confirmUnlinkButton(version)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(releases.row(version)).toHaveCount(0);
      await expect(releases.linkButton()).toBeFocused();
    }
    await expect(releases.empty()).toBeVisible();
  });

  test('gives it to the switch after a row goes when the session is offered no button that links', async ({
    page,
  }) => {
    await signInWithScopes(page, SESSION_SCOPES.featuresEditor);
    const releases = await openFeature(page, BULK_IMPORT);

    await releases.unlinkButton('v1.6.0').focus();
    await page.keyboard.press('Enter');
    await expect(releases.cancelUnlinkButton('v1.6.0')).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');

    await expect(releases.row('v1.6.0')).toHaveCount(0);
    await expect(releases.showEndedSwitch()).toBeFocused();
  });

  test('gives the focus to the button that links when an unlink is refused because the link was gone already, and the confirmation is cancelled', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    const releases = await openFeature(page, BULK_IMPORT, model);

    await releases.unlinkButton('v1.6.0').focus();
    await page.keyboard.press('Enter');
    await expect(releases.cancelUnlinkButton('v1.6.0')).toBeFocused();
    model.unlinkFeatureFromRelease(BULK_IMPORT.slug, 'release-1-6-0');
    await updateMswMocks(page, 'featureCatalog', model);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(releases.unlinkDialog('v1.6.0')).toContainText(
      'This release is no longer linked to this feature.',
    );
    await expect(releases.row('v1.6.0')).toHaveCount(0);
    await releases.cancelUnlinkButton('v1.6.0').press('Enter');

    await expect(releases.unlinkDialog('v1.6.0')).toBeHidden();
    await expect(releases.linkButton()).toBeFocused();
  });
});

test.describe('the Features of a release, from the keyboard alone', () => {
  test('links a Feature and unlinks it, with the focus on the button of the card after each', async ({
    page,
  }) => {
    const card = await openRelease(page, 'release-1-5-0-rc1');
    const writes = recordWrites(page, RELEASE_LINKS);

    await card.linkButton().focus();
    await page.keyboard.press('Enter');
    await expect(card.featureField()).toBeFocused();
    await expectFocusTrapped(page, card.linkDialog());
    await card.featureField().focus();
    await searchAndChoose(page, 'Search by name', 'bulk');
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
    await card.expectNames([BULK_IMPORT.name]);
    await expect(card.linkButton()).toBeFocused();

    await card.unlinkButton(BULK_IMPORT.name).focus();
    await page.keyboard.press('Enter');
    await expect(card.cancelUnlinkButton(BULK_IMPORT.name)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card.unlinkDialog(BULK_IMPORT.name)).toBeHidden();
    await expect(card.unlinkButton(BULK_IMPORT.name)).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(card.cancelUnlinkButton(BULK_IMPORT.name)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(card.confirmUnlinkButton(BULK_IMPORT.name)).toBeFocused();
    await page.keyboard.press('Enter');

    // The only row of the card went: it says there is none, and offers to link.
    await expect(card.empty()).toBeVisible();
    await expect(card.linkButton()).toBeFocused();
    expect(writes.map(({ method }) => method)).toEqual(['PUT', 'DELETE']);
  });

  test('holds the focus in the dialog, and gives it back to the button on Escape and on Cancel', async ({
    page,
  }) => {
    const card = await openRelease(page, 'release-1-4-0');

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

  test('keeps the focus on the button that links after one of two rows goes', async ({
    page,
  }) => {
    const card = await openRelease(page, 'release-1-4-0');
    await card.expectNames(['Dashboard widgets', BULK_IMPORT.name]);

    await card.unlinkButton(BULK_IMPORT.name).focus();
    await page.keyboard.press('Enter');
    await expect(card.cancelUnlinkButton(BULK_IMPORT.name)).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');

    await card.expectNames(['Dashboard widgets']);
    await expect(card.linkButton()).toBeFocused();
  });
});

test.describe('the "Retry" of a card of links, from the keyboard alone', () => {
  const CARDS = [
    {
      driver: (page: Page) => new FeatureFlagLinksDriver(page),
      links: /^\/api\/features\/[^/]+\/feature-flags$/,
      name: 'flags',
      read: /^\/api\/feature-flags$/,
    },
    {
      driver: (page: Page) => new FeatureEntitlementLinksDriver(page),
      links: /^\/api\/features\/[^/]+\/entitlements$/,
      name: 'entitlements',
      read: /^\/api\/entitlements$/,
    },
    {
      driver: (page: Page) => new FeatureReleaseLinksDriver(page),
      links: /^\/api\/features\/[^/]+\/releases$/,
      name: 'releases',
      read: /^\/api\/releases$/,
    },
  ];

  for (const { driver, links, name, read } of CARDS) {
    test(`of the linked ${name} that could not be read: stays under the focus while they are read, and hands it to the button that links`, async ({
      page,
    }) => {
      const held = await holdRequests(page, {
        methods: ['GET'],
        pathname: links,
      });
      await refuseRequests(page, { pathname: links });
      await openFeature(page, BULK_IMPORT);
      const card = driver(page);
      const retry = card.card().getByRole('button', { name: 'Retry' });

      await retry.focus();
      await page.keyboard.press('Enter');

      await expect.poll(() => held.reached()).toBe(1);
      await expect(retry).toHaveAttribute('aria-disabled', 'true');
      await expect(retry).toBeFocused();
      await held.release();

      await expect(retry).toHaveCount(0);
      await expect(card.linkButton()).toBeFocused();
    });

    test(`of the ${name}: stays under the focus while the read is out, and hands it to the button that links`, async ({
      page,
    }) => {
      // The read asked again is held: the hold is installed before the refusal, which the first
      // read meets alone.
      const held = await holdRequests(page, {
        methods: ['GET'],
        pathname: read,
      });
      await refuseRequests(page, { pathname: read });
      await openFeature(page, BULK_IMPORT);
      const card = driver(page);
      const retry = card.card().getByRole('button', { name: 'Retry' });

      await retry.focus();
      await page.keyboard.press('Enter');

      await expect.poll(() => held.reached()).toBe(1);
      await expect(retry).toHaveAttribute('aria-disabled', 'true');
      await expect(retry).toBeFocused();
      await held.release();

      await expect(card.linkButton()).toBeVisible();
      await expect(retry).toHaveCount(0);
      await expect(card.linkButton()).toBeFocused();
    });

    test(`of the ${name}: keeps the focus when the read fails again`, async ({
      page,
    }) => {
      await refuseRequests(page, { pathname: read, times: 2 });
      // Each read takes a moment, so that the second one can be seen to start and to end.
      await delayRequests(page, { methods: ['GET'], ms: 500, pathname: read });
      await openFeature(page, BULK_IMPORT);
      const card = driver(page);
      const retry = card.card().getByRole('button', { name: 'Retry' });

      await retry.focus();
      await page.keyboard.press('Enter');
      await expect(retry).toHaveAttribute('aria-disabled', 'true');
      await expect(retry).not.toHaveAttribute('aria-disabled', 'true');
      await expect(retry).toBeFocused();

      await page.keyboard.press('Enter');
      await expect(card.linkButton()).toBeFocused();
    });
  }
});

test.describe('the "Retry" of a card whose ended links could not be read, from the keyboard alone', () => {
  test('stays with the refusal under the focus while they are read, though the live rows are known, and hands it to the button that links', async ({
    page,
  }) => {
    const pathname = /^\/api\/features\/[^/]+\/releases$/;
    const search = /includeEnded=true/;
    // The one installed last meets a request first: the first read of the ended links is refused
    // by the last, the one asked again is held and then refused by the first, the third passes.
    await refuseRequests(page, { pathname, search });
    const held = await holdRequests(page, {
      methods: ['GET'],
      pathname,
      search,
    });
    await refuseRequests(page, { pathname, search });
    const releases = await openFeature(page, BULK_IMPORT);
    const problem = releases.card().getByTestId('feature-releases-error');
    const retry = releases.card().getByRole('button', { name: 'Retry' });
    // What a screen reader hears: the hidden status of the retry, and the alert, whose node is
    // marked in the page to tell it from one inserted after it.
    const status = problem.getByRole('status');
    const alert = problem.getByRole('alert');
    const marked = () => alert.evaluate((node) => 'beforeRetry' in node);
    await expect(releases.rows()).toHaveCount(2);
    await releases.showEndedSwitch().focus();
    await page.keyboard.press('Space');
    await expect(problem).toBeVisible();
    await expect(status).toBeEmpty();
    // Hidden and positioned absolutely, it stays placed against its own block: placed against a
    // distant one, it could lengthen the page.
    expect(
      await status.evaluate(
        (node) => (node as HTMLElement).offsetParent === node.parentElement,
      ),
    ).toBe(true);
    await alert.evaluate((node) => Object.assign(node, { beforeRetry: true }));

    await retry.focus();
    await page.keyboard.press('Enter');

    await expect.poll(() => held.reached()).toBe(1);
    await expect(retry).toHaveAttribute('aria-disabled', 'true');
    await expect(retry).toBeFocused();
    await expect(problem).toBeVisible();
    await expect(releases.rows()).toHaveCount(0);
    await expect(status).toHaveText('Loading the releases');
    expect(await marked()).toBe(true);
    await held.release();

    // Refused again: the alert is a new one, which is said again.
    await expect(retry).not.toHaveAttribute('aria-disabled', 'true');
    await expect(retry).toBeFocused();
    await expect(status).toBeEmpty();
    expect(await marked()).toBe(false);

    await page.keyboard.press('Enter');
    await expect(releases.rows()).toHaveCount(4);
    await expect(releases.linkButton()).toBeFocused();
  });
});

test.describe('the "Retry" of what could not be read about releases, from the keyboard alone', () => {
  const DOWN = { code: 'UNAVAILABLE', detail: 'It is down.', status: 503 };

  test('puts the focus on the picker once a Retry has read the releases of the dialog of a Feature, for the Retry goes away', async ({
    page,
  }) => {
    // The card behind the dialog and the dialog share the read, which fails once.
    await refuseRequests(page, { pathname: /^\/api\/releases$/ });
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    const releases = new FeatureReleaseLinksDriver(page);
    await page.goto(releases.linkDialogPath(BULK_IMPORT.slug));

    await releases
      .linkDialog()
      .getByTestId('link-feature-release-problem')
      .getByRole('button', { name: 'Retry' })
      .press('Enter');

    await expect(releases.releaseField()).toBeFocused();
  });

  test('keeps the focus in the card of a release once a Retry has read its Features', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('listFeatures', DOWN);
    const card = await openRelease(page, 'release-1-4-0', model);

    await card.problem().getByRole('button', { name: 'Retry' }).press('Enter');

    await card.expectNames(['Dashboard widgets', BULK_IMPORT.name]);
    await expect(
      card.card().getByRole('group', { name: 'Features' }),
    ).toBeFocused();
  });
});
