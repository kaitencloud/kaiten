import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureEntitlementLinksDriver } from '../_support/drivers/feature-entitlement-links.driver';
import { FeatureFlagDetailDriver } from '../_support/drivers/feature-flag-detail.driver';
import { FeatureFlagLinksDriver } from '../_support/drivers/feature-flag-links.driver';
import { FlagFeatureLinkDriver } from '../_support/drivers/flag-feature-link.driver';
import { EntitlementDetailDriver } from '../_support/drivers/entitlement-detail.driver';
import { LinkedFeaturesCardDriver } from '../_support/drivers/linked-features-card.driver';
import { ObjectFeatureLinkDriver } from '../_support/drivers/object-feature-link.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import { LINKED_FEATURES } from './feature-catalog.links-world';
import { createFeatureLinksCatalogModel } from './feature-catalog.scenarios';

// What the cards of a Feature's links offer a session, by the scopes of its token: a reader sees
// the links and is offered nothing to write; a writer that may not read the flags or the
// entitlements is told why it cannot link and is asked for nothing it may not read; and the card of
// a flag's page and of an entitlement's page, which list the Features, say so to a session that may
// not read them. The pages of a flag and of an entitlement, which manage the same links, offer a
// session that may only read nothing, and a session that writes what it may write, whatever it may
// read of the other objects. The dialogs that link have an address, which can be typed, the ones of
// a flag's and of an entitlement's page included: a session that may not link is told so there and
// left on the page. What the API refuses a session that the console offered is the Feature's other
// access specs.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const FLAG_READS = /^\/api\/feature-flags(\?.*)?$/;
const ENTITLEMENT_READS = /^\/api\/entitlements(\?.*)?$/;
const FEATURE_READS = /^\/api\/features(\?.*)?$/;
const LINK_WRITES =
  /^\/api\/features\/[^/]+\/(feature-flags|entitlements)(\/.*)?$/;

const CHECKOUT = LINKED_FEATURES.severalFlags;
const WORKSPACES = LINKED_FEATURES.entitlementsOnly;

const NEEDS_FLAGS =
  'Linking a flag needs the right to read feature flags, which your session does not have.';
const NEEDS_ENTITLEMENTS =
  'Linking an entitlement needs the right to read entitlements, which your session does not have.';

async function openFeature(
  page: Parameters<typeof installFeatureCatalogWorld>[0],
  feature: { name: string; slug: string },
  scopes: readonly string[],
) {
  const features = new FeatureCatalogDriver(page);
  const flags = new FeatureFlagLinksDriver(page);
  const entitlements = new FeatureEntitlementLinksDriver(page);
  await signInWithScopes(page, scopes);
  await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
  await features.gotoFeature(feature.slug, feature.name);

  return { entitlements, features, flags };
}

test.describe('a session that holds read:features only, on the cards of the links', () => {
  test('reads the flags with their role as text and the stage of the flag as a dash, offered no button, no editor and no unlink, and asks for no flag', async ({
    page,
  }) => {
    const flagReads = recordWrites(page, FLAG_READS, ['GET']);
    const writes = recordWrites(page, LINK_WRITES);
    const { flags } = await openFeature(
      page,
      CHECKOUT,
      SESSION_SCOPES.featuresReader,
    );

    await flags.expectNames([
      'Checkout banner',
      'Checkout kill switch',
      'Checkout experiment',
      'Checkout rollout',
      'New checkout flow',
    ]);
    // The role is a word, the stage of the flag is not read, and the last column is not drawn.
    expect(await flags.cells('Checkout rollout')).toEqual([
      'Checkout rollout checkout-rollout',
      'String',
      'Rollout',
      '—',
      'Mar 4, 2026',
    ]);
    for (const name of await flags.names()) {
      expect((await flags.cells(name))[3]).toBe('—');
      await expect(flags.roleTrigger(name)).toHaveCount(0);
      await expect(flags.unlinkButton(name)).toHaveCount(0);
    }
    await expect(flags.linkButton()).toHaveCount(0);
    await expect(flags.card()).not.toContainText(NEEDS_FLAGS);
    await expect(
      flags.card().getByRole('columnheader', { name: 'Actions' }),
    ).toHaveCount(0);
    // The links ended are one switch away, for a reader as for anyone.
    await flags.showEnded();
    await expect(flags.card().getByRole('button')).toHaveCount(0);
    expect(flagReads).toEqual([]);
    expect(writes).toEqual([]);
  });

  test('reads the entitlements the same way: no button, no unlink, and no entitlement asked for', async ({
    page,
  }) => {
    const entitlementReads = recordWrites(page, ENTITLEMENT_READS, ['GET']);
    const writes = recordWrites(page, LINK_WRITES);
    const { entitlements } = await openFeature(
      page,
      WORKSPACES,
      SESSION_SCOPES.featuresReader,
    );

    await entitlements.expectNames([
      'Audit retention',
      'Single sign-on',
      'Seats',
    ]);
    expect(await entitlements.cells('Seats')).toEqual([
      'Seats seats',
      'Number',
      'Jan 5, 2026',
    ]);
    await expect(entitlements.linkButton()).toHaveCount(0);
    await expect(entitlements.card().getByRole('button')).toHaveCount(0);
    await expect(entitlements.card()).not.toContainText(NEEDS_ENTITLEMENTS);
    expect(entitlementReads).toEqual([]);
    expect(writes).toEqual([]);
  });

  test('reads the beta stage of each flag once it may read the flags, and is still offered nothing that writes', async ({
    page,
  }) => {
    const flagReads = recordWrites(page, FLAG_READS, ['GET']);
    const { flags } = await openFeature(
      page,
      CHECKOUT,
      SESSION_SCOPES.featuresReaderOfLinks,
    );

    await expect
      .poll(async () => (await flags.cells('Checkout rollout'))[3])
      .toBe('Public beta');
    expect((await flags.cells('Checkout banner'))[3]).toBe('limited_preview');
    expect((await flags.cells('New checkout flow'))[3]).toBe('—');
    await expect(flags.linkButton()).toHaveCount(0);
    await expect(flags.card().getByRole('button')).toHaveCount(0);
    expect(flagReads.length).toBeGreaterThan(0);
  });
});

test.describe('a session that writes the Features and may not read the flags', () => {
  test('sees the flags it is linked to, says why it cannot link one, and asks for no flag', async ({
    page,
  }) => {
    const flagReads = recordWrites(page, FLAG_READS, ['GET']);
    const { flags } = await openFeature(
      page,
      CHECKOUT,
      SESSION_SCOPES.featuresWriteOnly,
    );

    await flags.expectNames([
      'Checkout banner',
      'Checkout kill switch',
      'Checkout experiment',
      'Checkout rollout',
      'New checkout flow',
    ]);
    await expect(flags.linkButton()).toHaveCount(0);
    await expect(flags.card().getByText(NEEDS_FLAGS)).toBeVisible();
    // The stage of the flags is theirs to read: dashes, and nothing else of the card is lost.
    for (const name of await flags.names()) {
      expect((await flags.cells(name))[3]).toBe('—');
    }
    await expect(flags.unlinkButton('Checkout rollout')).toBeVisible();
    await expect(flags.roleTrigger('Checkout rollout')).toBeVisible();
    expect(flagReads).toEqual([]);
  });

  test('has the entitlements of the Feature whole, button included, when it may read them', async ({
    page,
  }) => {
    const { entitlements } = await openFeature(
      page,
      WORKSPACES,
      SESSION_SCOPES.featuresWriterWithEntitlements,
    );

    await entitlements.expectNames([
      'Audit retention',
      'Single sign-on',
      'Seats',
    ]);
    await expect(entitlements.linkButton()).toBeVisible();
    await expect(entitlements.card()).not.toContainText(NEEDS_ENTITLEMENTS);
  });
});

test.describe('a session that writes the Features and may not read the entitlements', () => {
  test('sees the entitlements it is linked to, says why it cannot link one, and asks for no entitlement', async ({
    page,
  }) => {
    const entitlementReads = recordWrites(page, ENTITLEMENT_READS, ['GET']);
    const { entitlements, flags } = await openFeature(
      page,
      WORKSPACES,
      SESSION_SCOPES.featuresWriterWithFlags,
    );

    await entitlements.expectNames([
      'Audit retention',
      'Single sign-on',
      'Seats',
    ]);
    await expect(entitlements.linkButton()).toHaveCount(0);
    await expect(
      entitlements.card().getByText(NEEDS_ENTITLEMENTS),
    ).toBeVisible();
    await expect(entitlements.unlinkButton('Seats')).toBeVisible();
    // The flags it may read are offered as usual.
    await expect(flags.linkButton()).toBeVisible();
    expect(entitlementReads).toEqual([]);
  });
});

test.describe('the address of a dialog that links, typed by a session that may not link', () => {
  const CASES = [
    ['reads the Features only', SESSION_SCOPES.featuresReader, 'link-flag'],
    [
      'reads the Features only',
      SESSION_SCOPES.featuresReader,
      'link-entitlement',
    ],
    [
      'writes the Features and may not read the flags',
      SESSION_SCOPES.featuresWriteOnly,
      'link-flag',
    ],
    [
      'writes the Features and may not read the entitlements',
      SESSION_SCOPES.featuresWriterWithFlags,
      'link-entitlement',
    ],
  ] as const;

  for (const [who, scopes, dialog] of CASES) {
    test(`/${dialog}, for a session that ${who}: it is told so and left on the page, with no dialog`, async ({
      page,
    }) => {
      const flagReads = recordWrites(page, FLAG_READS, ['GET']);
      const entitlementReads = recordWrites(page, ENTITLEMENT_READS, ['GET']);
      const writes = recordWrites(page, LINK_WRITES);
      await signInWithScopes(page, scopes);
      await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());

      await page.goto(`/catalog/features/${CHECKOUT.slug}/${dialog}`);

      await expectToast(page, "You don't have access to this action.");
      await expect(page).toHaveURL(`/catalog/features/${CHECKOUT.slug}`);
      await new FeatureCatalogDriver(page).expectPageLoaded(CHECKOUT.name);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      // What the session may not read is not asked for, by the page or by the dialog.
      if (dialog === 'link-flag') {
        expect(flagReads).toEqual([]);
      } else {
        expect(entitlementReads).toEqual([]);
      }
      expect(writes).toEqual([]);
    });
  }
});

test.describe('the address of the dialog that links a flag to a Feature, typed by a session that may not link', () => {
  const CASES = [
    ['reads and does not write', SESSION_SCOPES.featuresReaderOfLinks],
    ['reads the flags and not the Features', SESSION_SCOPES.flagsReader],
  ] as const;

  for (const [who, scopes] of CASES) {
    test(`for a session that ${who}: it is told so and left on the page of the flag, with no dialog`, async ({
      page,
    }) => {
      const writes = recordWrites(page, LINK_WRITES);
      await signInWithScopes(page, scopes);
      await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());

      await page.goto('/feature-flags/dark-theme-toggle/link-feature');

      await expectToast(page, "You don't have access to this action.");
      await expect(page).toHaveURL('/feature-flags/dark-theme-toggle');
      const flag = new FeatureFlagDetailDriver(page);
      await flag.expectLoaded('Dark theme toggle');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(writes).toEqual([]);
    });
  }
});

test.describe('the address of the dialog that links an entitlement to a Feature, typed by a session that may not link', () => {
  const CASES = [
    ['reads and does not write', SESSION_SCOPES.featuresReaderOfLinks],
    [
      'reads the entitlements and not the Features',
      SESSION_SCOPES.entitlementsReader,
    ],
  ] as const;

  for (const [who, scopes] of CASES) {
    test(`for a session that ${who}: it is told so and left on the page of the entitlement, with no dialog`, async ({
      page,
    }) => {
      const writes = recordWrites(page, LINK_WRITES);
      await signInWithScopes(page, scopes);
      await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());

      await page.goto('/catalog/entitlements/seats/link-feature');

      await expectToast(page, "You don't have access to this action.");
      await expect(page).toHaveURL('/catalog/entitlements/seats');
      await new EntitlementDetailDriver(page).expectLoaded('Seats');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(writes).toEqual([]);
    });
  }
});

test.describe('the pages of a flag and of an entitlement, for a session that may not read the Features', () => {
  test('the page of a flag says it may not, keeps its other cards, and asks for no Feature', async ({
    page,
  }) => {
    const reads = recordWrites(page, FEATURE_READS, ['GET']);
    const flag = new FeatureFlagDetailDriver(page);
    await signInWithScopes(page, SESSION_SCOPES.flagsReader);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await flag.goto('new-checkout-flow');
    await flag.expectLoaded('New checkout flow');
    const card = new LinkedFeaturesCardDriver(page, 'flag');

    await expect(card.needsScope()).toBeVisible();
    await expect(card.rows()).toHaveCount(0);
    await expect(card.card().getByRole('link')).toHaveCount(0);
    await expect(page.getByText('General Information')).toBeVisible();
    expect(reads).toEqual([]);
  });

  test('the page of an entitlement says it may not, keeps its other cards, and asks for no Feature', async ({
    page,
  }) => {
    const reads = recordWrites(page, FEATURE_READS, ['GET']);
    const entitlement = new EntitlementDetailDriver(page);
    await signInWithScopes(page, SESSION_SCOPES.entitlementsReader);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await entitlement.goto('seats');
    await entitlement.expectLoaded('Seats');
    const card = new LinkedFeaturesCardDriver(page, 'entitlement');

    await expect(card.needsScope()).toBeVisible();
    await expect(card.rows()).toHaveCount(0);
    await expect(card.card().getByRole('link')).toHaveCount(0);
    expect(reads).toEqual([]);
  });
});

test.describe('the pages of a flag and of an entitlement, by what a session may read and write', () => {
  async function openFlag(
    page: Parameters<typeof installFeatureCatalogWorld>[0],
    scopes: readonly string[],
    slug: string,
    name: string,
  ) {
    const flag = new FeatureFlagDetailDriver(page);
    await signInWithScopes(page, scopes);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await flag.goto(slug);
    await flag.expectLoaded(name);

    return new FlagFeatureLinkDriver(page);
  }

  async function openSeats(
    page: Parameters<typeof installFeatureCatalogWorld>[0],
    scopes: readonly string[],
  ) {
    const entitlement = new EntitlementDetailDriver(page);
    await signInWithScopes(page, scopes);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await entitlement.goto('seats');
    await entitlement.expectLoaded('Seats');

    return new ObjectFeatureLinkDriver(page, 'entitlement');
  }

  test('offer a session that reads everything and writes nothing no link, no editor and no unlink', async ({
    page,
  }) => {
    const writes = recordWrites(page, LINK_WRITES);
    const flag = await openFlag(
      page,
      SESSION_SCOPES.readsEverything,
      'new-checkout-flow',
      'New checkout flow',
    );
    await flag.expectNames(['New checkout']);
    await expect(flag.card().getByText('Gating')).toBeVisible();
    await expect(flag.card().getByRole('button')).toHaveCount(0);

    await page.goto('/feature-flags/dark-theme-toggle');
    await expect(flag.empty()).toBeVisible();
    await expect(flag.linkButton()).toHaveCount(0);

    await page.goto('/catalog/entitlements/seats');
    const entitlement = new ObjectFeatureLinkDriver(page, 'entitlement');
    await entitlement.expectNames(['Team workspaces']);
    await expect(entitlement.card().getByRole('button')).toHaveCount(0);
    await expect(entitlement.linkButton()).toHaveCount(0);
    expect(writes).toEqual([]);
  });

  test('offer the link of a flag, its role and its unlink to a session that writes the Features and reads the flags only', async ({
    page,
  }) => {
    const entitlementReads = recordWrites(page, ENTITLEMENT_READS, ['GET']);
    const card = await openFlag(
      page,
      SESSION_SCOPES.featuresWriterWithFlags,
      'new-checkout-flow',
      'New checkout flow',
    );

    await expect(card.roleTrigger('New checkout flow')).toBeVisible();
    await expect(card.unlinkButton('New checkout')).toBeVisible();

    await page.goto('/feature-flags/dark-theme-toggle');
    await card.openLinkDialog();
    await card.featureField().click();
    await expect(
      page.getByRole('option', { name: /Bulk import/ }),
    ).toBeVisible();
    expect(entitlementReads).toEqual([]);
  });

  test('offer the link of an entitlement and its unlink to a session that writes the Features and reads the entitlements only', async ({
    page,
  }) => {
    const flagReads = recordWrites(page, FLAG_READS, ['GET']);
    const card = await openSeats(
      page,
      SESSION_SCOPES.featuresWriterWithEntitlements,
    );

    await expect(card.unlinkButton('Team workspaces')).toBeVisible();
    await card.openLinkDialog();
    await card.featureField().click();
    await expect(
      page.getByRole('option', { name: /Bulk import/ }),
    ).toBeVisible();
    expect(flagReads).toEqual([]);
  });
});
