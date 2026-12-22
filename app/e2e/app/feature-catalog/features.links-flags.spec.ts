import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { settle } from '../_support/assertions/accessibility';
import { expectErrorToast } from '../_support/assertions/toast';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFlagLinksDriver } from '../_support/drivers/feature-flag-links.driver';
import { updateMswMocks } from '../_support/mocks/install-app-mocks';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { createFeatureLinksCatalogModel } from './feature-catalog.scenarios';
import { LINKED_FEATURES } from './feature-catalog.links-world';

// The card of the feature flags on the page of a Feature: what each link shows, a flag linked with
// a role, the role changed where it is shown, a flag another Feature serves refused in the dialog,
// an unlink after its confirmation, and the links that ended behind the switch. The model answers
// as the API does, and the timeline of the page shows what each write made.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const LINKS = /^\/api\/features\/[^/]+\/feature-flags(\/.*)?$/;

const CHECKOUT = LINKED_FEATURES.severalFlags;
const IMPORT = LINKED_FEATURES.endedLinks;

async function openFeature(
  page: Parameters<typeof installFeatureCatalogWorld>[0],
  feature: { name: string; slug: string },
) {
  const features = new FeatureCatalogDriver(page);
  const flags = new FeatureFlagLinksDriver(page);
  const model = await installFeatureCatalogWorld(
    page,
    createFeatureLinksCatalogModel(),
  );
  await features.gotoFeature(feature.slug, feature.name);

  return { features, flags, model };
}

test.describe('the feature flags of a Feature', () => {
  test('lists each flag with its type, its role, its beta stage and when it was linked, the newest link first', async ({
    page,
  }) => {
    const { flags } = await openFeature(page, CHECKOUT);

    await flags.expectNames([
      'Checkout banner',
      'Checkout kill switch',
      'Checkout experiment',
      'Checkout rollout',
      'New checkout flow',
    ]);
    expect(await flags.cells('Checkout rollout')).toEqual([
      'Checkout rollout checkout-rollout',
      'String',
      'Rollout',
      'Public beta',
      'Mar 4, 2026',
      'Unlink',
    ]);
    // A flag with no role, and a stage of the organization's own, shown as it is written.
    expect(await flags.cells('Checkout banner')).toEqual([
      'Checkout banner checkout-banner',
      'Object (JSON)',
      'None',
      'limited_preview',
      'Mar 8, 2026',
      'Unlink',
    ]);
    // No stage is a dash.
    expect((await flags.cells('New checkout flow'))[3]).toBe('—');
    await expect(flags.flagLink('New checkout flow')).toHaveAttribute(
      'href',
      '/feature-flags/new-checkout-flow',
    );
  });

  test('links a flag with a role, shows it with its role and records the link in the timeline', async ({
    page,
  }) => {
    const { features, flags } = await openFeature(page, IMPORT);
    const writes = recordWrites(page, LINKS);
    await features.expectEntryCount(11);

    await flags.openLinkDialog();
    await expect(page).toHaveURL(flags.linkDialogPath(IMPORT.slug));
    await flags.chooseFlag('csv', /CSV columns/);
    await flags.chooseRoleInDialog('Kill switch');
    await flags.submitLinkButton().click();

    await expectToast(page, 'Linked to CSV columns');
    await expect(flags.linkDialog()).toBeHidden();
    await expect(page).toHaveURL(`/catalog/features/${IMPORT.slug}`);
    expect(writes).toEqual([
      {
        body: { role: 'KILL_SWITCH' },
        method: 'PUT',
        pathname: '/api/features/bulk-import/feature-flags/csv-columns',
      },
    ]);
    await expect(flags.row('CSV columns')).toContainText('Kill switch');
    await features.expectEntryCount(12);
    expect((await features.entryTexts())[0]).toContain(
      'Linked to feature flag CSV columns as Kill switch',
    );
  });

  test('links a flag with no role by sending no body', async ({ page }) => {
    const { flags } = await openFeature(page, IMPORT);
    const writes = recordWrites(page, LINKS);

    await flags.openLinkDialog();
    await flags.chooseFlag('dark', /Dark theme toggle/);
    await flags.submitLinkButton().click();

    await expect(flags.row('Dark theme toggle')).toBeVisible();
    expect(writes).toEqual([
      {
        body: null,
        method: 'PUT',
        pathname: '/api/features/bulk-import/feature-flags/dark-theme-toggle',
      },
    ]);
  });

  test('offers only the flags the Feature is not linked to, and keeps a refusal in the dialog', async ({
    page,
  }) => {
    const { flags } = await openFeature(page, IMPORT);

    await flags.openLinkDialog();
    await flags.flagField().click();
    // Import beta is linked to this Feature already; the others of the organization are offered.
    await expect(page.getByRole('option', { name: /Import beta/ })).toHaveCount(
      0,
    );
    // They are in the order of their names, not in the order the API answers.
    await expect(page.getByRole('option')).toHaveText([
      'Checkout banner (checkout-banner)',
      'Checkout experiment (checkout-experiment)',
      'Checkout kill switch (checkout-kill-switch)',
      'Checkout rollout (checkout-rollout)',
      'CSV columns (csv-columns)',
      'Dark theme toggle (dark-theme-toggle)',
      'Import wizard (import-wizard)',
      'New checkout flow (new-checkout-flow)',
    ]);

    await page.keyboard.press('Escape');
    await flags.chooseFlag('new checkout flow', /New checkout flow/);
    await flags.submitLinkButton().click();

    // The flag serves another Feature: the console says which, by its name, and the dialog stays
    // open on it.
    await expect(flags.linkDialog()).toContainText(
      'This flag already serves the feature “New checkout”.',
    );
    await expect(flags.linkDialog()).not.toContainText('already linked');
    await expect(flags.linkDialog()).toBeVisible();
    await expect(flags.row('New checkout flow')).toHaveCount(0);

    // Another flag can be chosen and sent from the same dialog.
    await flags.chooseFlag('csv', /CSV columns/);
    await flags.submitLinkButton().click();
    await expect(flags.row('CSV columns')).toBeVisible();
    await expect(flags.linkDialog()).toBeHidden();
  });

  test('changes a role where it is shown, and puts it back from the toast', async ({
    page,
  }) => {
    const { features, flags } = await openFeature(page, CHECKOUT);
    const writes = recordWrites(page, LINKS);
    await features.expectEntryCount(9);

    await flags.changeRole('Checkout banner', 'Rollout');

    await expectToast(page, 'Change saved: Role');
    await expect(flags.row('Checkout banner')).toContainText('Rollout');
    await features.expectEntryCount(10);
    // The flag had no role: the timeline says it was given one.
    expect((await features.entryTexts())[0]).toContain(
      'Role Rollout given to feature flag Checkout banner',
    );

    await page
      .locator('[data-sonner-toast]')
      .getByRole('button', { name: 'Undo' })
      .click();
    await expect(flags.row('Checkout banner')).toContainText('None');
    await features.expectEntryCount(11);
    expect((await features.entryTexts())[0]).toContain(
      'Role Rollout removed from feature flag Checkout banner',
    );
    expect(writes).toEqual([
      {
        body: { role: 'ROLLOUT' },
        method: 'PUT',
        pathname: '/api/features/new-checkout/feature-flags/checkout-banner',
      },
      {
        body: null,
        method: 'PUT',
        pathname: '/api/features/new-checkout/feature-flags/checkout-banner',
      },
    ]);
  });

  test('says in the timeline from what role to what a role changed', async ({
    page,
  }) => {
    const { features, flags } = await openFeature(page, CHECKOUT);
    await features.expectEntryCount(9);

    await flags.changeRole('Checkout rollout', 'Kill switch');
    await features.expectEntryCount(10);
    expect((await features.entryTexts())[0]).toContain(
      'Role on feature flag Checkout rollout changed from Rollout to Kill switch',
    );

    await flags.changeRole('Checkout rollout', 'None');
    await features.expectEntryCount(11);
    expect((await features.entryTexts())[0]).toContain(
      'Role Kill switch removed from feature flag Checkout rollout',
    );
    // The history that was there is read as it was written, with the roles of the day.
    expect((await features.entryTexts()).join('\n')).toContain(
      'Role on feature flag Checkout rollout changed from Gating to Rollout',
    );
  });

  test('says which Feature has the flag when a role is changed on a link that moved', async ({
    page,
  }) => {
    const { flags, model } = await openFeature(page, CHECKOUT);
    await expect(flags.row('Checkout banner')).toBeVisible();
    // Meanwhile the flag was unlinked here and linked to another Feature.
    model.unlinkFeatureFromFlag(CHECKOUT.slug, 'checkout-banner');
    model.linkFeatureToFlag(IMPORT.slug, 'checkout-banner');
    await updateMswMocks(page, 'featureCatalog', model);

    await flags.changeRole('Checkout banner', 'Rollout');

    await expectErrorToast(
      page,
      `This flag already serves the feature “${IMPORT.name}”.`,
    );
    // The card is read again: the link is gone from this Feature.
    await expect(flags.row('Checkout banner')).toHaveCount(0);
  });

  test('unlinks a flag after a confirmation that says the link stays in the history', async ({
    page,
  }) => {
    const { features, flags } = await openFeature(page, IMPORT);
    const writes = recordWrites(page, LINKS);

    const dialog = await flags.openUnlinkDialog('Import beta');
    await expect(dialog).toContainText(
      'The link ends. It stays in the history of this feature',
    );
    await flags.cancelUnlinkButton('Import beta').click();
    await expect(dialog).toBeHidden();
    // The focus is back on the button that asked.
    await expect(flags.unlinkButton('Import beta')).toBeFocused();
    expect(writes).toEqual([]);

    await flags.openUnlinkDialog('Import beta');
    await flags.confirmUnlinkButton('Import beta').click();

    await expectToast(page, 'Unlinked from Import beta');
    await expect(flags.row('Import beta')).toHaveCount(0);
    expect(writes).toEqual([
      {
        body: null,
        method: 'DELETE',
        pathname: '/api/features/bulk-import/feature-flags/import-beta',
      },
    ]);
    expect((await features.entryTexts())[0]).toContain(
      'Unlinked from feature flag Import beta (role: Rollout)',
    );
    await expect(flags.empty()).toBeVisible();
  });

  test('shows the links that ended, after the live ones and muted, only when asked', async ({
    page,
  }) => {
    const { flags } = await openFeature(page, IMPORT);

    await flags.expectNames(['Import beta']);
    await flags.showEnded();

    await flags.expectNames([
      'Import beta',
      'Import wizard',
      'Legacy importer',
    ]);
    // The flag is deleted: its name is plain text, and the link says why it ended.
    await expect(flags.flagLink('Legacy importer')).toHaveCount(0);
    expect(await flags.cells('Legacy importer')).toEqual([
      'Legacy importer legacy-importer',
      '—',
      'Gating',
      '—',
      'Jan 21, 2026 Flag deleted Feb 25, 2026',
      '',
    ]);
    // The flag exists still: its page is one click away, and the role it had is text.
    expect(await flags.cells('Import wizard')).toEqual([
      'Import wizard import-wizard',
      '—',
      'Rollout',
      '—',
      'Feb 10, 2026 Unlinked Feb 20, 2026',
      '',
    ]);
    await expect(flags.flagLink('Import wizard')).toHaveAttribute(
      'href',
      '/feature-flags/import-wizard',
    );
    await expect(flags.roleTrigger('Import wizard')).toHaveCount(0);
    await expect(flags.unlinkButton('Import wizard')).toHaveCount(0);

    await flags.showEnded(false);
    await flags.expectNames(['Import beta']);
  });
});

test.describe('the links of the timeline', () => {
  const nameOfEntry = (features: FeatureCatalogDriver, sentence: string) =>
    features.entryLinks(features.entries().filter({ hasText: sentence }));

  test('leads from the name of a flag to its page', async ({ page }) => {
    const { features } = await openFeature(page, IMPORT);
    const link = nameOfEntry(
      features,
      'Unlinked from feature flag Import wizard',
    );

    // The flag was unlinked and exists still, so its name is a link, and only its name.
    await expect(link).toHaveText('Import wizard');
    await expect(link).toHaveAttribute('href', '/feature-flags/import-wizard');
    await link.click();

    await expect(page).toHaveURL('/feature-flags/import-wizard');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Import wizard' }),
    ).toBeVisible();
  });

  test('writes the name of a deleted flag as plain text, on each of its entries', async ({
    page,
  }) => {
    const { features } = await openFeature(page, IMPORT);
    const entries = features.entries().filter({ hasText: 'Legacy importer' });

    await expect(entries).not.toHaveCount(0);
    await expect(features.entryLinks(entries)).toHaveCount(0);
  });
});

test.describe('the role in its cell', () => {
  test('opens with the keyboard, picks with it, and leaves the focus on its trigger', async ({
    page,
  }) => {
    const { flags } = await openFeature(page, CHECKOUT);
    const trigger = flags.roleTrigger('Checkout banner');

    await trigger.focus();
    await page.keyboard.press('Enter');
    const editor = flags.inline().editor('Edit the role of Checkout banner');
    await expect(editor).toBeVisible();

    // Escape drops the choice and gives the focus back.
    await page.keyboard.press('Escape');
    await expect(editor).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(flags.row('Checkout banner')).toContainText('None');

    await page.keyboard.press('Enter');
    await expect(editor).toBeVisible();
    await editor.getByRole('button', { name: 'A/B test' }).focus();
    await page.keyboard.press('Enter');
    await expect(editor).toBeHidden();
    await expect(flags.row('Checkout banner')).toContainText('A/B test');
    await expect(trigger).toBeFocused();
  });

  test.describe('on a wide screen', () => {
    test.use({ viewport: { height: 900, width: 1440 } });

    test('opens its list under the value, no wider than the roles it offers', async ({
      page,
    }) => {
      const { flags } = await openFeature(page, CHECKOUT);
      const trigger = flags.roleTrigger('Checkout banner');

      await trigger.click();
      const editor = flags.inline().editor('Edit the role of Checkout banner');
      await expect(editor).toBeVisible();
      await settle(page);

      const [from, list] = await Promise.all([
        trigger.boundingBox(),
        editor.boundingBox(),
      ]);
      expect(Math.abs((list?.x ?? 0) - (from?.x ?? 0))).toBeLessThanOrEqual(1);
      expect(list?.y).toBeGreaterThan(from?.y ?? 0);
      // Wide enough for its longest role, and not the width of a searchable list.
      expect(list?.width).toBeGreaterThanOrEqual(160);
      expect(list?.width).toBeLessThan(220);
    });
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { height: 812, width: 375 } });

    test('opens inside the screen and the card does not push the page sideways', async ({
      page,
    }) => {
      const { flags } = await openFeature(page, CHECKOUT);

      await flags.roleTrigger('Checkout banner').scrollIntoViewIfNeeded();
      await flags.roleTrigger('Checkout banner').click();
      const editor = flags.inline().editor('Edit the role of Checkout banner');
      await expect(editor).toBeInViewport({ ratio: 1 });
      await editor.getByRole('button', { name: 'Gating' }).click();
      await expect(flags.row('Checkout banner')).toContainText('Gating');

      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  });
});

test.describe('the focus in the card', () => {
  test('opens the dialog on the picker of the flag, and goes to the button that links once an unlink is confirmed from the keyboard', async ({
    page,
  }) => {
    const { flags } = await openFeature(page, IMPORT);

    await flags.openLinkDialog();
    await expect(flags.flagField()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(flags.linkDialog()).toBeHidden();

    await flags.unlinkButton('Import beta').press('Enter');
    await expect(flags.unlinkDialog('Import beta')).toBeVisible();
    await flags.confirmUnlinkButton('Import beta').focus();
    await page.keyboard.press('Enter');

    // The row that held the focus is gone: it is on the button of the card that links.
    await expect(flags.row('Import beta')).toHaveCount(0);
    await expect(flags.linkButton()).toBeFocused();
  });
});
