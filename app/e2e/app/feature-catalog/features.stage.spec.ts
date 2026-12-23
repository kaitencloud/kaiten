import {
  expect,
  expectErrorToast,
  expectToast,
  recordWrites,
  test,
} from '../_support/app-test';
import { delayRequests } from '../_support/assertions/requests';
import { expectNoToast } from '../_support/assertions/toast';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureLifecycleDriver } from '../_support/drivers/feature-lifecycle.driver';
import { FeatureReleaseLinksDriver } from '../_support/drivers/feature-release-links.driver';
import { updateMswMocks } from '../_support/mocks/install-app-mocks';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { startInLanguage } from '../_support/language';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import {
  createFeatureCatalogModel,
  createFeatureLinksCatalogModel,
} from './feature-catalog.scenarios';
import { LINKED_FEATURES } from './feature-catalog.links-world';
import { FEATURES } from './feature-catalog.world';

// A Feature moved to another stage in the dialog that a button opens over its page or over the
// list: what it sends, what the timeline records, the warning the API returns after the move,
// archiving, and what the dialog does when someone else moved the Feature first. The model
// answers as the API does, and the Releases the dialog offers are the ones of the Release
// pages: the two models are linked.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const WRITES = /^\/api\/features(\/.*)?$/;
const RELEASE_READS = /^\/api\/releases(\/.*)?$/;

const SSO = FEATURES.targetPostponedTwice;
const DARK_MODE = FEATURES.backToPlanned;
const SLACK_DIGEST = FEATURES.archivedWithDeletedRelease;

test.describe('moving a Feature to another stage from its page', () => {
  test('sends the stage, the Release and the note, and the timeline records them with a link to the Release', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(SSO.slug, SSO.name);
    await features.expectEntryCount(7);

    await lifecycle.changeStageButton().click();
    await lifecycle.expectStageDialogOpen();
    await lifecycle.moveTo('Generally available', {
      note: 'Shipped with 1.4.0.',
      release: 'v1.4.0',
    });

    await lifecycle.expectStageDialogClosed();
    await expectToast(page, 'Stage changed to Generally available');
    expect(writes).toEqual([
      {
        body: {
          note: 'Shipped with 1.4.0.',
          releaseSlug: 'release-1-4-0',
          stage: 'GA',
        },
        method: 'POST',
        pathname: '/api/features/single-sign-on/change-stage',
      },
    ]);
    // The page is at the stage the API answered, with no read of the Feature to get there.
    await expect(features.header().locator('[data-stage="GA"]')).toBeVisible();
    await expect(
      features.field(features.lifecycleCard(), 'Stage'),
    ).toContainText('Generally available');
    await expect(
      features.field(features.lifecycleCard(), 'Stage'),
    ).toContainText('Since Mar 26, 2026');
    // The timeline has the new entry first, newest first, with who made it and the Release.
    await features.expectEntryCount(8);
    const entry = features.entries().first();
    await expect(entry).toContainText('Moved from');
    await expect(entry.locator('[data-stage="BETA"]')).toBeVisible();
    await expect(entry.locator('[data-stage="GA"]')).toBeVisible();
    await expect(entry).toContainText('with release v1.4.0');
    await expect(entry.getByRole('link', { name: 'v1.4.0' })).toHaveAttribute(
      'href',
      '/releases/release-1-4-0',
    );
    await expect(entry).toContainText('“Shipped with 1.4.0.”');
    await expect(entry).toContainText('by E2E Tester');
    // Ada Lovelace made its last change before; the session that moved it made this one.
    await expect(
      features.field(features.detailsCard(), 'Updated by'),
    ).toContainText('E2E Tester');
  });

  test('opens with nothing chosen, the current stage disabled and marked, and sends nothing until a stage is', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(SSO.slug, SSO.name);

    await lifecycle.changeStageButton().click();

    await lifecycle.expectStageDialogOpen();
    for (const stage of [
      'Planned',
      'Alpha',
      'Beta',
      'Generally available',
      'Deprecated',
      'Archived',
    ]) {
      await expect(lifecycle.stageChoice(stage)).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    }
    await expect(lifecycle.stageChoice('Beta')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(lifecycle.stageChoice('Beta')).toContainText('Current stage');
    await expect(lifecycle.saveStageButton()).toBeDisabled();
    await expect(lifecycle.releaseField()).toBeVisible();

    // Choosing the current stage chooses nothing: the click is made though the choice says it
    // is disabled, which is what a person who does not read it does.
    await lifecycle.stageChoice('Beta').click({ force: true });
    await expect(lifecycle.stageChoice('Beta')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(lifecycle.saveStageButton()).toBeDisabled();
    expect(writes).toEqual([]);

    await lifecycle.stageChoice('Alpha').click();
    await expect(lifecycle.saveStageButton()).toBeEnabled();
  });

  test('moves a Feature to GA with no Release, then shows what the API noticed and stays until it is done with', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(DARK_MODE.slug, DARK_MODE.name);

    await lifecycle.changeStageButton().click();
    await lifecycle.moveTo('Generally available');

    // The dialog stays, with what was done and then each warning, and takes the focus.
    const heading = lifecycle
      .stageDialog()
      .getByRole('heading', { name: 'Stage changed to Generally available' });
    await expect(heading).toBeVisible();
    await expect(heading).toBeFocused();
    await expect(lifecycle.stageResult()).toContainText(
      'Stage changed to Generally available',
    );
    await expect(lifecycle.stageWarnings()).toContainText(
      'Nothing records where this feature is carried: no release is linked to it, and no change of its stage names the release it came with.',
    );
    await expect(lifecycle.stageWarnings().getByRole('listitem')).toHaveCount(
      1,
    );
    await expect(lifecycle.doneButton()).toBeVisible();
    // The form is gone, and nothing said it in a toast: the dialog says it.
    await expect(lifecycle.stageGroup()).toHaveCount(0);
    await expect(lifecycle.saveStageButton()).toHaveCount(0);
    await expectNoToast(page);
    expect(writes).toEqual([
      {
        body: { stage: 'GA' },
        method: 'POST',
        pathname: '/api/features/dark-mode/change-stage',
      },
    ]);

    await lifecycle.doneButton().click();

    await lifecycle.expectStageDialogClosed();
    await expect(features.header().locator('[data-stage="GA"]')).toBeVisible();
    // The warning is not recorded anywhere: asked again, a move to another stage and back
    // raises it again, and nothing of it is in the timeline.
    await expect(features.entries().first()).not.toContainText('carried');
    // The focus is back on the control that opened the dialog.
    await expect(lifecycle.changeStageButton()).toBeFocused();
  });

  test('raises no warning for a move to GA of a Feature that a Release is linked to, though the change names none', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const releases = new FeatureReleaseLinksDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    // In beta, with no Release linked and none named by a change of its stage: the move
    // would be warned about as it stands.
    const { severalFlags: checkout } = LINKED_FEATURES;
    await features.gotoFeature(checkout.slug, checkout.name);
    await releases.openLinkDialog();
    await releases.chooseRelease('v1.4.0');
    await releases.submitLinkButton().click();
    await expectToast(page, 'Linked to v1.4.0');

    await lifecycle.changeStageButton().click();
    await lifecycle.moveTo('Generally available');

    await expectToast(page, 'Stage changed to Generally available');
    await lifecycle.expectStageDialogClosed();
    expect(writes.at(-1)).toEqual({
      body: { stage: 'GA' },
      method: 'POST',
      pathname: `/api/features/${checkout.slug}/change-stage`,
    });
  });

  test('raises no warning for a move to GA that names a Release', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(DARK_MODE.slug, DARK_MODE.name);

    await lifecycle.changeStageButton().click();
    await lifecycle.moveTo('Generally available', { release: 'v1.6.0' });

    await lifecycle.expectStageDialogClosed();
    await expectToast(page, 'Stage changed to Generally available');
  });

  test('is taken from the keyboard: the focus starts on the first stage that can be chosen, Escape closes it and gives the focus back', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(SSO.slug, SSO.name);
    await lifecycle.changeStageButton().focus();

    await page.keyboard.press('Enter');

    await lifecycle.expectStageDialogOpen();
    // Beta is the stage of the Feature: the first thing to decide is the first stage that is not.
    await expect(lifecycle.stageChoice('Planned')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(lifecycle.stageChoice('Alpha')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(lifecycle.stageChoice('Alpha')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(lifecycle.saveStageButton()).toBeEnabled();

    await page.keyboard.press('Escape');

    await lifecycle.expectStageDialogClosed();
    await expect(lifecycle.changeStageButton()).toBeFocused();
  });

  test('sends once when Save is pressed twice before the API has answered, and keeps the button inert meanwhile', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await delayRequests(page, { ms: 600, pathname: /\/change-stage$/ });
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(SSO.slug, SSO.name);

    await lifecycle.changeStageButton().click();
    await lifecycle.stageChoice('Alpha').click();
    await lifecycle.saveStageButton().dblclick();

    await expect(lifecycle.saveStageButton()).toBeDisabled();
    await lifecycle.expectStageDialogClosed();
    await expectToast(page, 'Stage changed to Alpha');
    expect(writes).toHaveLength(1);
  });
});

test.describe('closing the dialog of a change of stage', () => {
  test('is refused while the request is out and while the warning shows, so that the warning is read', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await delayRequests(page, { ms: 600, pathname: /\/change-stage$/ });
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(DARK_MODE.slug, DARK_MODE.name);

    await lifecycle.changeStageButton().click();
    await lifecycle.stageChoice('Generally available').click();
    await lifecycle.saveStageButton().click();
    // Escape comes at once, before the API has answered.
    await page.keyboard.press('Escape');
    await expect(
      lifecycle.stageDialog().getByRole('button', { name: 'Cancel' }),
    ).toBeDisabled();

    // The answer raised a warning: the dialog is still there to show it, and the Escape key
    // does not take it away.
    await expect(lifecycle.stageWarnings()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(lifecycle.stageWarnings()).toBeVisible();
    await lifecycle.doneButton().click();
    await lifecycle.expectStageDialogClosed();
  });
});

test.describe('moving a Feature from its page, then going back to the list', () => {
  test('draws the list with the new stage at once, though reading the list again is slow', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    // Every read of the list is held back: a list that was only marked stale would be drawn
    // with the old stage until the read behind it landed.
    await delayRequests(page, {
      methods: ['GET'],
      ms: 800,
      pathname: /^\/api\/features$/,
    });
    await installFeatureCatalogWorld(page);
    await features.gotoList();
    await features.showRowsPerPage(20);
    await expect(features.stageOf(SSO.name)).toHaveAttribute(
      'data-stage',
      'BETA',
    );
    await features.open(SSO.name);
    await features.expectPageLoaded(SSO.name);

    await lifecycle.changeStageButton().click();
    await lifecycle.moveTo('Deprecated');
    await lifecycle.expectStageDialogClosed();
    await page.goBack();

    await expect(features.row(SSO.name)).toBeVisible();
    expect(await features.stageOf(SSO.name).getAttribute('data-stage')).toBe(
      'DEPRECATED',
    );
  });
});

test.describe('archiving a Feature', () => {
  test('is the dialog opened with Archived chosen, and leaves a page with neither Archive nor Delete', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(SSO.slug, SSO.name);
    // A Feature that left Planned cannot be deleted: Archive is what the header offers.
    await expect(lifecycle.archiveButton()).toBeVisible();
    await expect(lifecycle.deleteButton()).toHaveCount(0);

    await lifecycle.archiveButton().click();

    await lifecycle.expectStageDialogOpen();
    await expect(lifecycle.stageChoice('Archived')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(lifecycle.stageChoice('Archived')).toBeFocused();
    await expect(lifecycle.saveStageButton()).toBeEnabled();
    await lifecycle.saveStageButton().click();

    await lifecycle.expectStageDialogClosed();
    await expectToast(page, 'Stage changed to Archived');
    expect(writes).toEqual([
      {
        body: { stage: 'ARCHIVED' },
        method: 'POST',
        pathname: '/api/features/single-sign-on/change-stage',
      },
    ]);
    await expect(
      features.header().locator('[data-stage="ARCHIVED"]'),
    ).toBeVisible();
    await expect(lifecycle.archiveButton()).toHaveCount(0);
    await expect(lifecycle.deleteButton()).toHaveCount(0);
    // Changing the stage and editing are still there: nothing is final.
    await expect(lifecycle.changeStageButton()).toBeVisible();
    await expect(features.nameEditor()).toBeVisible();
  });

  test('names the deployment zones that run a Release linked to the Feature, and archives it all the same', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    // Linked to v1.4.0, which both production zones run and staging ran before it moved on,
    // and to v1.6.0, which no zone ran.
    const { endedLinks: bulkImport } = LINKED_FEATURES;
    await features.gotoFeature(bulkImport.slug, bulkImport.name);

    await lifecycle.archiveButton().click();
    await lifecycle.expectStageDialogOpen();
    await lifecycle.saveStageButton().click();

    await expect(lifecycle.stageWarnings().getByRole('listitem')).toHaveText([
      '2 deployment zones currently run a release linked to this feature: Production EU and Production US.',
    ]);
    await expectNoToast(page);
    await lifecycle.doneButton().click();
    await lifecycle.expectStageDialogClosed();
    await expect(
      features.header().locator('[data-stage="ARCHIVED"]'),
    ).toBeVisible();
  });

  test('gives the number of these zones alone to a session that may not read deployment zones', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await signInWithScopes(page, SESSION_SCOPES.featuresEditorWithReleases);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    const { endedLinks: bulkImport } = LINKED_FEATURES;
    await features.gotoFeature(bulkImport.slug, bulkImport.name);

    await lifecycle.archiveButton().click();
    await lifecycle.expectStageDialogOpen();
    await lifecycle.saveStageButton().click();

    await expect(lifecycle.stageWarnings().getByRole('listitem')).toHaveText([
      '2 deployment zones currently run a release linked to this feature.',
    ]);
    await expect(lifecycle.stageDialog()).not.toContainText('Production');
  });

  test('says how many Instances are still granted an entitlement the Feature is linked to, and archives it all the same', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    const { entitlementsOnly: workspaces } = LINKED_FEATURES;
    await features.gotoFeature(workspaces.slug, workspaces.name);

    await lifecycle.archiveButton().click();
    await lifecycle.expectStageDialogOpen();
    await lifecycle.saveStageButton().click();

    // The sentence is the console's, with the number of Instances the API counted, each once.
    await expect(lifecycle.stageResult()).toContainText(
      'Stage changed to Archived',
    );
    await expect(lifecycle.stageWarnings().getByRole('listitem')).toHaveText([
      '3 instances are still granted an entitlement this feature is linked to.',
    ]);
    await expectNoToast(page);
    expect(writes).toEqual([
      {
        body: { stage: 'ARCHIVED' },
        method: 'POST',
        pathname: `/api/features/${workspaces.slug}/change-stage`,
      },
    ]);

    await lifecycle.doneButton().click();

    await lifecycle.expectStageDialogClosed();
    await expect(
      features.header().locator('[data-stage="ARCHIVED"]'),
    ).toBeVisible();
    // The warning is not recorded: the timeline gained the move to Archived, as its newest entry,
    // and no entry of it says a word of the Instances.
    await features.expectEntryCount(6);
    const moved = features.entriesOfKind('moved').first();
    await expect(moved).toContainText('Moved from');
    await expect(moved.locator('[data-stage="ARCHIVED"]')).toBeVisible();
    await expect(features.entries().first()).toHaveAttribute(
      'data-kind',
      'moved',
    );
    for (const text of await features.entryTexts()) {
      expect(text).not.toMatch(/instance|granted/i);
    }
  });

  test('raises no such warning for a Feature that no Instance is granted anything of', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await features.gotoFeature(
      LINKED_FEATURES.severalFlags.slug,
      LINKED_FEATURES.severalFlags.name,
    );

    await lifecycle.archiveButton().click();
    await lifecycle.expectStageDialogOpen();
    await lifecycle.saveStageButton().click();

    await lifecycle.expectStageDialogClosed();
    await expectToast(page, 'Stage changed to Archived');
  });

  test('can be changed in the dialog before it is sent, and carries a note', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(SSO.slug, SSO.name);

    await lifecycle.archiveButton().click();
    await lifecycle.stageChoice('Deprecated').click();
    await lifecycle.stageNoteField().fill('Replaced by the new sign-in.');
    await lifecycle.saveStageButton().click();

    await lifecycle.expectStageDialogClosed();
    expect(writes[0]?.body).toEqual({
      note: 'Replaced by the new sign-in.',
      stage: 'DEPRECATED',
    });
    await expect(
      features.header().locator('[data-stage="DEPRECATED"]'),
    ).toBeVisible();
  });

  test('is not offered for a Feature that is archived, which can still be moved out of it', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(SLACK_DIGEST.slug, SLACK_DIGEST.name);
    await expect(lifecycle.archiveButton()).toHaveCount(0);
    await expect(lifecycle.deleteButton()).toHaveCount(0);

    await lifecycle.changeStageButton().click();
    await lifecycle.expectStageDialogOpen();
    await expect(lifecycle.stageChoice('Archived')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await lifecycle.moveTo('Beta');

    await lifecycle.expectStageDialogClosed();
    await expectToast(page, 'Stage changed to Beta');
    expect(writes[0]?.body).toEqual({ stage: 'BETA' });
    await expect(
      features.header().locator('[data-stage="BETA"]'),
    ).toBeVisible();
    // Out of Archived, the Feature can be archived again.
    await expect(lifecycle.archiveButton()).toBeVisible();
  });
});

test.describe('moving a Feature to another stage from its row', () => {
  test('opens the dialog over the list, with no address of its own, and leaves the row at its new stage', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogWorld(page);
    await features.gotoList();
    await expect(features.stageOf(DARK_MODE.name)).toHaveAttribute(
      'data-stage',
      'PLANNED',
    );

    await lifecycle.rowChangeStageButton(DARK_MODE.name).click();

    await lifecycle.expectStageDialogOpen();
    await expect(page).toHaveURL('/catalog/features');
    await expect(lifecycle.stageDialog()).toContainText(
      `Moves ${DARK_MODE.name} to another stage.`,
    );
    await expect(lifecycle.stageChoice('Planned')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await lifecycle.moveTo('Beta', { note: 'Back in the beta.' });

    await lifecycle.expectStageDialogClosed();
    await expectToast(page, 'Stage changed to Beta');
    await expect(page).toHaveURL('/catalog/features');
    await expect(features.stageOf(DARK_MODE.name)).toHaveAttribute(
      'data-stage',
      'BETA',
    );
    expect(writes).toEqual([
      {
        body: { note: 'Back in the beta.', stage: 'BETA' },
        method: 'POST',
        pathname: '/api/features/dark-mode/change-stage',
      },
    ]);
  });

  test('keeps the result and its warning on screen when the filter of the list hides the row once it has moved', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogWorld(page);
    await features.gotoList();
    await features.filterByStages('Planned');
    await expect(features.row(DARK_MODE.name)).toBeVisible();

    await lifecycle.rowChangeStageButton(DARK_MODE.name).click();
    await lifecycle.moveTo('Generally available');

    // The Feature has left Planned: its row is gone from the list the filter keeps, and the
    // dialog, which is the list's and not the row's, still shows what the API noticed.
    await expect(features.row(DARK_MODE.name)).toHaveCount(0);
    await expect(lifecycle.stageWarnings()).toContainText(
      'Nothing records where this feature is carried',
    );
    await lifecycle.doneButton().click();
    await lifecycle.expectStageDialogClosed();
    await expect(features.row(DARK_MODE.name)).toHaveCount(0);
  });
});

test.describe('the Release a change of stage names', () => {
  test('is a Release of the organization, searched by its version, and can be taken back to none', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(SSO.slug, SSO.name);

    await lifecycle.changeStageButton().click();
    await lifecycle.stageChoice('Alpha').click();
    await lifecycle.releaseField().click();
    await expect(page.getByRole('option')).toHaveText([
      'v1.5.0-rc1',
      'v1.4.0',
      'v1.3.0',
      'v1.6.0',
    ]);
    await page.getByPlaceholder('Search a release').fill('1.3');
    await expect(page.getByRole('option')).toHaveText(['v1.3.0']);
    await page.getByRole('option', { exact: true, name: 'v1.3.0' }).click();
    await expect(lifecycle.releaseField('v1.3.0')).toBeVisible();

    // Picked, then taken back: None is offered once there is something to take back.
    await lifecycle.releaseField('v1.3.0').click();
    await page.getByRole('option', { exact: true, name: 'None' }).click();
    await expect(lifecycle.releaseField('None')).toBeVisible();
    await lifecycle.saveStageButton().click();

    await lifecycle.expectStageDialogClosed();
    expect(writes[0]?.body).toEqual({ stage: 'ALPHA' });
  });

  test('says in its place that naming one needs a scope the session lacks, and asks for none', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const reads = recordWrites(page, RELEASE_READS, ['GET']);
    const writes = recordWrites(page, WRITES);
    await signInWithScopes(page, ['read:features', 'write:features']);
    // No Release model is served: a request for the Releases would fail the spec.
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(SSO.slug, SSO.name);

    await lifecycle.changeStageButton().click();

    await expect(lifecycle.releaseUnavailable()).toContainText(
      'Naming a release needs the read:releases scope, which your session does not hold.',
    );
    await expect(lifecycle.releaseUnavailable()).toHaveAttribute(
      'data-state',
      'needsScope',
    );
    await lifecycle.moveTo('Alpha');
    await lifecycle.expectStageDialogClosed();
    expect(reads).toEqual([]);
    expect(writes[0]?.body).toEqual({ stage: 'ALPHA' });
  });
});

test.describe('what the API refuses a change of stage with', () => {
  test('says in a toast that someone else moved the Feature, reads it again and closes the dialog', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const model = createFeatureCatalogModel();
    await installFeatureCatalogWorld(page, model);
    await features.gotoFeature(SSO.slug, SSO.name);
    await expect(
      features.header().locator('[data-stage="BETA"]'),
    ).toBeVisible();

    // Another person moves the Feature to GA after this page read it, and the API says so to
    // the next that asks for the same.
    model.changeFeatureStage('single-sign-on', { stage: 'GA' });
    model.setNextProblem('changeFeatureStage', {
      code: 'ChangeFeatureStage.AlreadyInStage',
      detail: 'Feature "single-sign-on" is already GA',
      status: 409,
    });
    await updateMswMocks(page, 'featureCatalog', model);
    await lifecycle.changeStageButton().click();
    await lifecycle.moveTo('Generally available');

    // In the console's words, naming the stage as it shows it, not the API's sentence.
    await expectErrorToast(
      page,
      'This feature is already at the Generally available stage.',
    );
    await lifecycle.expectStageDialogClosed();
    // The page was read again: it is where the other person left it.
    await expect(features.header().locator('[data-stage="GA"]')).toBeVisible();
    await expect(
      features.field(features.lifecycleCard(), 'Stage'),
    ).toContainText('Generally available');
  });

  test('shows a Release that is gone on the Release field, keeps the form and lets another be picked', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    const model = createFeatureCatalogModel();
    model.setNextProblem('changeFeatureStage', {
      code: 'ChangeFeatureStage.ReleaseNotFound',
      detail: 'Release "release-1-4-0" not found',
      status: 404,
    });
    await installFeatureCatalogWorld(page, model);
    await features.gotoFeature(SSO.slug, SSO.name);

    await lifecycle.changeStageButton().click();
    await lifecycle.moveTo('Generally available', {
      note: 'Shipped.',
      release: 'v1.4.0',
    });

    await expect(
      lifecycle
        .stageDialog()
        .getByText('This release no longer exists. Pick another one, or none.'),
    ).toBeVisible();
    await lifecycle.expectStageDialogOpen();
    await expect(lifecycle.stageChoice('Generally available')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(lifecycle.stageNoteField()).toHaveValue('Shipped.');
    await expect(lifecycle.releaseField('v1.4.0')).toBeFocused();
    await expectNoToast(page);

    await lifecycle.releaseField('v1.4.0').click();
    await page.getByRole('option', { exact: true, name: 'v1.3.0' }).click();
    await expect(
      lifecycle.stageDialog().getByText('This release no longer exists'),
    ).toHaveCount(0);
    await lifecycle.saveStageButton().click();

    await lifecycle.expectStageDialogClosed();
    expect(writes.map(({ body }) => body)).toEqual([
      { note: 'Shipped.', releaseSlug: 'release-1-4-0', stage: 'GA' },
      { note: 'Shipped.', releaseSlug: 'release-1-3-0', stage: 'GA' },
    ]);
  });

  test('shows a note the API will not take on the note, in a panel that scrolls and a window that is small', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const model = createFeatureCatalogModel();
    model.setNextProblem('changeFeatureStage', {
      code: 'ChangeFeatureStage.InvalidNote',
      detail: 'a note is 1 to 500 characters, and not blank',
      status: 422,
    });
    await installFeatureCatalogWorld(page, model);
    await page.setViewportSize({ height: 560, width: 390 });
    await features.gotoFeature(SSO.slug, SSO.name);

    await lifecycle.changeStageButton().click();
    await lifecycle.stageChoice('Alpha').click();
    await lifecycle.stageNoteField().fill('Why.');
    await lifecycle.saveStageButton().click();

    const refusal = lifecycle
      .stageDialog()
      .getByText('a note is 1 to 500 characters, and not blank');
    await expect(refusal).toBeVisible();
    await expect(refusal).toBeInViewport();
    await expect(lifecycle.stageNoteField()).toBeFocused();
    await expect(lifecycle.stageNoteField()).toHaveValue('Why.');
    await lifecycle.expectStageDialogOpen();
  });

  test('says anything else in a toast, as the other forms do, keeps the form and can be sent again', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const model = createFeatureCatalogModel();
    model.setNextError('changeFeatureStage', 500);
    await installFeatureCatalogWorld(page, model);
    await features.gotoFeature(SSO.slug, SSO.name);

    await lifecycle.changeStageButton().click();
    await lifecycle.moveTo('Alpha');

    await expectErrorToast(page);
    await lifecycle.expectStageDialogOpen();
    await expect(lifecycle.stageChoice('Alpha')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(lifecycle.saveStageButton()).toBeEnabled();

    await lifecycle.saveStageButton().click();

    await lifecycle.expectStageDialogClosed();
    await expectToast(page, 'Stage changed to Alpha');
  });
});

test.describe('the dialog of a change of stage in French', () => {
  test('reads in French, from the button to the warning, and in the vocabulary of the console', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');
    await startInLanguage(page, 'fr');
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(DARK_MODE.slug, DARK_MODE.name);

    await lifecycle.openStageDialog();
    await expect(lifecycle.stageChoice('Planifiée')).toContainText(
      'Étape actuelle',
    );
    await expect(lifecycle.stageNoteField()).toBeVisible();
    await expect(lifecycle.releaseField()).toBeVisible();

    await lifecycle.moveTo('Disponible');

    await expect(
      lifecycle
        .stageDialog()
        .getByRole('heading', { name: 'Étape changée : Disponible' }),
    ).toBeFocused();
    await expect(lifecycle.stageWarnings()).toContainText(
      'Rien n’indique où cette fonctionnalité est livrée',
    );
    await lifecycle.doneButton().click();
    await lifecycle.expectStageDialogClosed();
  });
});
