import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { BillingNavDriver } from '../_support/drivers/billing-nav.driver';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFormDriver } from '../_support/drivers/feature-form.driver';
import { FeatureLifecycleDriver } from '../_support/drivers/feature-lifecycle.driver';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import { createFeatureCatalogModel } from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// What the API refuses a session, and what the console does with it. A session whose token names no
// scope of the Features is told so by the API in the place of every screen but the navigation, whose
// entry is not gated; and a console whose token says nothing of its scopes offers every control, since
// the API has the last word, and says a refusal of a write in the words the API wrote it.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const WRITES = /^\/api\/features(\/.*)?$/;

const SAVED_VIEWS = FEATURES.neverLeftPlannedWithTarget;
const SSO = FEATURES.targetPostponedTwice;

test.describe('a session with no scope of the Features', () => {
  // A billing reader: the token names what billing shows, and nothing of the Features.
  test.beforeEach(async ({ page }) => {
    await signInWithScopes(page, SESSION_SCOPES.reader);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
  });

  test('keeps the Features entry of the navigation, and is told by the API on the list that it may not read them', async ({
    page,
  }) => {
    const nav = new BillingNavDriver(page);

    await nav.gotoShell();
    await nav.open();
    await expect(nav.entry('Features')).toBeVisible();
    await nav.entry('Features').click();

    await expect(page).toHaveURL('/catalog/features');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Restricted access' }),
    ).toBeVisible();
    await expect(
      page.getByText('missing required scope: read:features'),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Go Home' })).toBeVisible();
    await expect(page.getByRole('button', { name: /try again/i })).toHaveCount(
      0,
    );
    // The entry is not gated: it is still there, and still marks the page.
    await expect(nav.entry('Features')).toHaveAttribute('aria-current', 'page');
  });

  test('is told so the same way on the page of a Feature, under an old edit address and at the address of the dialog that creates one, which draws no form', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);

    for (const address of [
      `/catalog/features/${SSO.slug}`,
      `/catalog/features/${SSO.slug}?mode=configure`,
      '/catalog/features/new',
    ]) {
      await page.goto(address);

      await expect(
        page.getByRole('heading', { level: 1, name: 'Restricted access' }),
      ).toBeVisible();
      await expect(
        page.getByText('missing required scope: read:features'),
      ).toBeVisible();
      await form.expectDialogClosed();
    }
    expect(writes).toEqual([]);
  });
});

test.describe('a console whose token says nothing of its scopes', () => {
  test('offers every control and says in the API words a write the API refuses, from each dialog and each editor of the page', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const model = createFeatureCatalogModel();
    // Three refusals, each worded for the call it answers, so that each toast is the one asked for.
    for (const operation of [
      'deleteFeature',
      'updateFeature',
      'changeFeatureStage',
    ] as const) {
      model.setNextProblem(operation, {
        code: 'Auth.MissingScope',
        detail: `missing required scope: write:features (${operation})`,
        status: 403,
      });
    }
    await installFeatureCatalogAppMocks(page, model);
    await features.gotoFeature(SAVED_VIEWS.slug, SAVED_VIEWS.name);
    await features.expectHeaderActions(['Change stage', 'Delete']);

    await lifecycle.deleteButton().click();
    await lifecycle.confirmDelete();
    await expectToast(
      page,
      'missing required scope: write:features (deleteFeature)',
    );
    await expect(lifecycle.deleteButton()).toBeVisible();

    // An edit in place that the API refuses says why, and the value goes back to the stored one.
    await features.editDescription('Keep a set of filters.');
    await expectToast(
      page,
      'missing required scope: write:features (updateFeature)',
    );
    await expect(features.descriptionEditor()).toHaveText(
      'Name a set of filters and come back to it.',
    );

    await lifecycle.changeStageButton().click();
    await lifecycle.stageChoice('Alpha').click();
    await lifecycle.stageNoteField().fill('Started.');
    await lifecycle.saveStageButton().click();
    await expectToast(
      page,
      'missing required scope: write:features (changeFeatureStage)',
    );
    await expect(lifecycle.stageChoice('Alpha')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(lifecycle.stageNoteField()).toHaveValue('Started.');
  });
});
