import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureLifecycleDriver } from '../_support/drivers/feature-lifecycle.driver';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import { createFeatureCatalogModel } from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// A change of stage may name the Release it came with, and the dialog lists the Releases of the
// organization for that, which takes the scope that lists them. A session that may write the
// Features and may not list the Releases changes a stage all the same and is told why none can be
// named; one whose token holds the scope names one, and the timeline links it.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const WRITES = /^\/api\/features(\/.*)?$/;
const RELEASE_READS = /^\/api\/releases(\/.*)?$/;

const SSO = FEATURES.targetPostponedTwice;
const DARK_MODE = FEATURES.backToPlanned;

const NEEDS_SCOPE =
  'Naming a release needs the read:releases scope, which your session does not hold.';

test.describe('a session that writes the Features and may not list the Releases', () => {
  test('changes a stage from a row and from Archive, names no Release, says why, and asks for none', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const reads = recordWrites(page, RELEASE_READS, ['GET']);
    const writes = recordWrites(page, WRITES);
    await signInWithScopes(page, SESSION_SCOPES.featuresEditor);
    // No model of the Releases is served: a request for them would fail the spec.
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    // From a row of the list.
    await features.gotoList();
    await lifecycle.rowChangeStageButton(DARK_MODE.name).click();
    await lifecycle.expectStageDialogOpen();
    await expect(lifecycle.releaseUnavailable()).toContainText(NEEDS_SCOPE);
    await lifecycle.moveTo('Beta', { note: 'Back in the beta.' });
    await lifecycle.expectStageDialogClosed();
    await expectToast(page, 'Stage changed to Beta');
    await expect(features.stageOf(DARK_MODE.name)).toHaveAttribute(
      'data-stage',
      'BETA',
    );

    // From Archive, on the page of a Feature.
    await features.gotoFeature(SSO.slug, SSO.name);
    await lifecycle.archiveButton().click();
    await lifecycle.expectStageDialogOpen();
    await expect(lifecycle.releaseUnavailable()).toContainText(NEEDS_SCOPE);
    await expect(lifecycle.releaseUnavailable()).toHaveAttribute(
      'data-state',
      'needsScope',
    );
    await lifecycle.saveStageButton().click();
    await lifecycle.expectStageDialogClosed();
    await expect(
      features.header().locator('[data-stage="ARCHIVED"]'),
    ).toBeVisible();

    expect(reads).toEqual([]);
    expect(writes.map(({ body }) => body)).toEqual([
      { note: 'Back in the beta.', stage: 'BETA' },
      { stage: 'ARCHIVED' },
    ]);
    // Neither move names a Release, and the timeline says none.
    await expect(features.entries().first()).toContainText('Moved from');
    await expect(features.entries().first()).not.toContainText('release');
  });
});

test.describe('a session that writes the Features and may list the Releases', () => {
  test('is offered the Releases of the organization, with no line to say it may not, and names one', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await signInWithScopes(page, SESSION_SCOPES.featuresEditorWithReleases);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(SSO.slug, SSO.name);

    await lifecycle.changeStageButton().click();
    await lifecycle.stageChoice('Generally available').click();

    await expect(lifecycle.releaseField()).toBeVisible();
    await expect(lifecycle.releaseUnavailable()).toHaveCount(0);
    await lifecycle.releaseField().click();
    await expect(page.getByRole('option')).toHaveText([
      'v1.5.0-rc1',
      'v1.4.0',
      'v1.3.0',
      'v1.6.0',
    ]);
    await page.getByRole('option', { exact: true, name: 'v1.4.0' }).click();
    await lifecycle.saveStageButton().click();

    await lifecycle.expectStageDialogClosed();
    expect(writes.map(({ body }) => body)).toEqual([
      { releaseSlug: 'release-1-4-0', stage: 'GA' },
    ]);
    await expect(features.entries().first()).toContainText(
      'with release v1.4.0',
    );
    await expect(
      features.entries().first().getByRole('link', { name: 'v1.4.0' }),
    ).toHaveAttribute('href', '/releases/release-1-4-0');
  });
});
