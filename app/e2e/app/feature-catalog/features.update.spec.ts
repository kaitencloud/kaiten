import {
  expect,
  expectErrorToast,
  expectToast,
  recordWrites,
  test,
} from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFormDriver } from '../_support/drivers/feature-form.driver';
import { updateMswMocks } from '../_support/mocks/install-app-mocks';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { createFeatureCatalogModel } from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// A Feature changed in the dialog a route opens over its page, from the page or from its row:
// what it sends on top of the Feature as the API holds it, what the timeline records when the
// target changes and what it does not, and what the API refuses it with. The model answers as
// the API does.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const WRITES = /^\/api\/features(\/.*)?$/;

const SAVED_VIEWS = FEATURES.neverLeftPlannedWithTarget;
const SCHEDULED = FEATURES.noDescriptionNoTag;

test.describe('changing the details of a Feature', () => {
  test('changes the name, the description and the tags from the page, and sends the target and nothing else as it was', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(SAVED_VIEWS.slug, SAVED_VIEWS.name);
    await features.expectEntryCount(2);

    await features.editLink().click();
    await form.expectDialogOpen('Edit Feature');
    await expect(page).toHaveURL(
      `/catalog/features/${SAVED_VIEWS.slug}?mode=configure`,
    );
    await expect(form.nameField()).toHaveValue('Saved views');
    expect(await form.chipTags()).toEqual(['productivity']);
    await form.nameField().fill('Saved views for teams');
    await form.descriptionField().fill('Keep a set of filters per team.');
    await form.addTags('filters');
    await form.submitButton('Update Feature').click();

    // The dialog closes on the page, which says what was changed.
    await form.expectDialogClosed();
    await expect(page).toHaveURL(`/catalog/features/${SAVED_VIEWS.slug}`);
    await features.expectPageLoaded('Saved views for teams');
    await expectToast(page, 'Feature updated successfully');
    expect(writes).toEqual([
      {
        body: {
          description: 'Keep a set of filters per team.',
          name: 'Saved views for teams',
          slug: 'saved-views',
          tags: ['filters', 'productivity'],
          target: { period: '2026-05', stage: 'ALPHA' },
        },
        method: 'PUT',
        pathname: '/api/features/saved-views',
      },
    ]);
    const details = features.detailsCard();
    await expect(features.field(details, 'Description')).toContainText(
      'Keep a set of filters per team.',
    );
    await expect(features.field(details, 'Tags')).toContainText('filters');
    await expect(features.field(details, 'Tags')).toContainText('productivity');
    await expect(
      features.field(features.lifecycleCard(), 'Target'),
    ).toContainText('May 2026');
    // A change of the name, the description or the tags writes no entry of the history.
    await features.expectEntryCount(2);
    // The title of the tab and the breadcrumbs follow the new name.
    await expect(page).toHaveTitle(
      'Saved views for teams · Features · Catalog · Kaiten',
    );
  });

  test('is opened from the row of the list, over the page of the Feature, and closes on the list', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();

    await features.rowEditLink('Dark mode').click();

    await expect(page).toHaveURL('/catalog/features/dark-mode?mode=configure');
    await form.expectDialogOpen('Edit Feature');
    await expect(page).toHaveTitle('Dark mode · Features · Catalog · Kaiten');
    await expect(form.nameField()).toHaveValue('Dark mode');
    await form.dialog().getByRole('button', { name: 'Cancel' }).click();
    await form.expectDialogClosed();
    // The dialog goes back to where it was opened from, and the icon that opened it is drawn there.
    await expect(page).toHaveURL('/catalog/features');
    await expect(features.rowEditLink('Dark mode')).toBeFocused();
  });

  test('lists the new name where the list says it, and the new tags', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoEdit(SAVED_VIEWS.slug, SAVED_VIEWS.name);

    await form.nameField().fill('Saved views for teams');
    await form.addTags('teams');
    await form.submitButton('Update Feature').click();
    await features.expectPageLoaded('Saved views for teams');
    await page
      .getByRole('navigation', { name: 'breadcrumb' })
      .getByRole('link', { name: 'Features' })
      .click();

    await features.expectListLoaded();
    await expect(features.row('Saved views for teams')).toBeVisible();
    await expect(features.row('Saved views')).toHaveCount(0);
    await expect(features.tagsOf('Saved views for teams')).toContainText(
      'teams',
    );
  });

  test('opens on the Feature as the API holds it, with the slug locked and no stage to choose', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await form.gotoEdit(
      FEATURES.gaWithRelease.slug,
      FEATURES.gaWithRelease.name,
    );

    await expect(form.nameField()).toHaveValue('CSV export');
    await expect(form.slugField()).toHaveValue('csv-export');
    await expect(form.slugField()).toBeDisabled();
    await expect(
      form
        .dialog()
        .getByText('The slug identifies the feature and cannot be changed.'),
    ).toBeVisible();
    await expect(form.descriptionField()).toHaveValue(
      'Export any list of the console as a CSV file.',
    );
    expect(await form.chipTags()).toEqual(['export', 'reporting']);
    // It was GA and had a target removed: a stage is not asked, and there is no target.
    await expect(form.stageSelect()).toHaveCount(0);
    await expect(form.targetStageSelect()).toContainText('No target');
    await expect(form.submitButton('Update Feature')).toBeDisabled();
  });

  test('sends a description that was emptied as absent, and the page shows none', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoEdit(
      FEATURES.gaWithRelease.slug,
      FEATURES.gaWithRelease.name,
    );

    await form.descriptionField().fill('');
    await form.submitButton('Update Feature').click();

    await form.expectDialogClosed();
    expect(writes).toHaveLength(1);
    expect(writes[0]?.body).toEqual({
      name: 'CSV export',
      slug: 'csv-export',
      tags: ['export', 'reporting'],
    });
    await expect(
      features.field(features.detailsCard(), 'Description'),
    ).toContainText('—');
    // Grace Hopper made the last change before; the session that saved it made this one.
    await expect(
      features.field(features.detailsCard(), 'Created by'),
    ).toContainText('Ada Lovelace');
    await expect(
      features.field(features.detailsCard(), 'Updated by'),
    ).toContainText('E2E Tester');
  });

  test('takes a tag back and sends the tags that remain', async ({ page }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoEdit(
      FEATURES.gaWithRelease.slug,
      FEATURES.gaWithRelease.name,
    );

    await form.removeTagButton('export').click();
    await form.submitButton('Update Feature').click();

    await form.expectDialogClosed();
    expect(writes[0]?.body).toMatchObject({ tags: ['reporting'] });
    await expect(
      features.field(features.detailsCard(), 'Tags'),
    ).not.toContainText('export');
  });
});

test.describe('changing the target of a Feature', () => {
  test('sets it, postpones it, brings it forward, changes its stage and removes it, each time the entry the API writes', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(SCHEDULED.slug, SCHEDULED.name);
    await features.expectEntryCount(1);
    const target = () => features.field(features.lifecycleCard(), 'Target');
    const edit = async (change: Parameters<FeatureFormDriver['aimAt']>[0]) => {
      await features.editLink().click();
      await form.expectDialogOpen('Edit Feature');
      await form.aimAt(change);
      await form.submitButton('Update Feature').click();
      await form.expectDialogClosed();
    };

    // 1. A target for a Feature that had none: "Target set".
    await edit({
      index: 'Q1',
      stage: 'Generally available',
      unit: 'Quarter',
      year: '2027',
    });
    await features.expectEntryCount(2);
    await expect(features.entriesOfChange('set')).toHaveCount(1);
    await expect(
      features.entriesOfChange('set').locator('[data-target-period]'),
    ).toHaveAttribute('data-target-period', '2027-Q1');
    await expect(target()).toContainText('Q1 2027');
    expect(writes[0]?.body).toEqual({
      name: 'Scheduled reports',
      slug: 'scheduled-reports',
      tags: [],
      target: { period: '2027-Q1', stage: 'GA' },
    });

    // 2. The same stage, a later period: "Target postponed".
    await edit({ index: 'Q3', stage: 'Generally available' });
    await features.expectEntryCount(3);
    await expect(features.entriesOfChange('postponed')).toHaveCount(1);
    expect(
      await features
        .entriesOfChange('postponed')
        .locator('[data-target-period]')
        .evaluateAll((labels) =>
          labels.map((label) => label.getAttribute('data-target-period')),
        ),
    ).toEqual(['2027-Q1', '2027-Q3']);
    await expect(target()).toContainText('Q3 2027');
    expect(writes[1]?.body).toMatchObject({
      target: { period: '2027-Q3', stage: 'GA' },
    });

    // 3. The same stage, an earlier period: "Target brought forward".
    await edit({ index: 'Q2', stage: 'Generally available' });
    await features.expectEntryCount(4);
    await expect(features.entriesOfChange('broughtForward')).toHaveCount(1);
    await expect(target()).toContainText('Q2 2027');

    // 4. Another stage aimed at: "Target changed", whatever the period.
    await edit({ stage: 'Beta' });
    await features.expectEntryCount(5);
    await expect(features.entriesOfChange('changed')).toHaveCount(1);
    await expect(
      features.entriesOfChange('changed').locator('[data-target-stage="BETA"]'),
    ).toHaveCount(1);
    expect(writes[3]?.body).toMatchObject({
      target: { period: '2027-Q2', stage: 'BETA' },
    });

    // 5. No target any more: "Target removed", and the body has none.
    await features.editLink().click();
    await form.expectDialogOpen('Edit Feature');
    await form.choose(form.targetStageSelect(), 'No target');
    await expect(form.yearField()).toHaveCount(0);
    await form.submitButton('Update Feature').click();
    await form.expectDialogClosed();
    await features.expectEntryCount(6);
    await expect(features.entriesOfChange('removed')).toHaveCount(1);
    await expect(target()).toContainText('No target');
    expect(writes[4]?.body).toEqual({
      name: 'Scheduled reports',
      slug: 'scheduled-reports',
      tags: [],
    });
    expect(Object.keys(writes[4]?.body ?? {})).not.toContain('target');
    expect(writes).toHaveLength(5);
  });

  test('moves a target to a month and a half of the year, in the units the dialog offers', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoEdit(SAVED_VIEWS.slug, SAVED_VIEWS.name);

    // It opens on what the Feature has: Alpha, in May 2026.
    await expect(form.targetStageSelect()).toContainText('Alpha');
    await expect(form.unitSelect()).toContainText('Month');
    await expect(form.yearField()).toHaveValue('2026');
    await expect(form.indexSelect('Month')).toContainText('May');

    await form.aimAt({
      index: 'H2',
      stage: 'Beta',
      unit: 'Half-year',
      year: '2027',
    });
    await form.submitButton('Update Feature').click();

    await form.expectDialogClosed();
    expect(writes[0]?.body).toMatchObject({
      target: { period: '2027-H2', stage: 'BETA' },
    });
    await expect(features.entriesOfChange('postponed')).toHaveCount(0);
    await expect(features.entriesOfChange('changed')).toHaveCount(1);
    await expect(
      features.field(features.lifecycleCard(), 'Target'),
    ).toContainText('H2 2027');
  });

  test('writes no entry for an edit that changes nothing: the body is the Feature as it stands, and it is not updated', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(SAVED_VIEWS.slug, SAVED_VIEWS.name);
    const updated = await features
      .field(features.detailsCard(), 'Updated')
      .textContent();
    await features.expectEntryCount(2);

    await features.editLink().click();
    await form.expectDialogOpen('Edit Feature');
    // A letter typed and taken back: the form is changed, and says what it opened with.
    await form.nameField().pressSequentially('x');
    await form.nameField().press('Backspace');
    await form.submitButton('Update Feature').click();

    await form.expectDialogClosed();
    expect(writes).toHaveLength(1);
    expect(writes[0]?.body).toEqual({
      description: 'Name a set of filters and come back to it.',
      name: 'Saved views',
      slug: 'saved-views',
      tags: ['productivity'],
      target: { period: '2026-05', stage: 'ALPHA' },
    });
    await features.expectEntryCount(2);
    await expect(features.field(features.detailsCard(), 'Updated')).toHaveText(
      updated ?? '',
    );
  });

  test('keeps the Feature at its stage: no stage is sent, whatever else is changed', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoEdit(
      FEATURES.targetPostponedTwice.slug,
      FEATURES.targetPostponedTwice.name,
    );

    await form.nameField().fill('Single sign-on (SSO)');
    await form.submitButton('Update Feature').click();

    await form.expectDialogClosed();
    expect(Object.keys(writes[0]?.body ?? {})).not.toContain('stage');
    await expect(features.header().locator('[data-stage]')).toHaveText('Beta');
  });
});

test.describe('what another tab does meanwhile', () => {
  test('keeps what it changed in what this form did not, and lets the form win on what both changed', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    const model = createFeatureCatalogModel();
    await installFeatureCatalogAppMocks(page, model);
    await form.gotoEdit(SAVED_VIEWS.slug, SAVED_VIEWS.name);

    // Another tab renames the Feature and moves its target, after the form opened.
    model.updateFeature('saved-views', {
      name: 'Saved views (renamed elsewhere)',
      slug: 'saved-views',
      tags: ['productivity'],
      target: { period: '2026-Q4', stage: 'ALPHA' },
    });
    await updateMswMocks(page, 'featureCatalog', model);
    await form.descriptionField().fill('Keep a set of filters.');
    await form.submitButton('Update Feature').click();

    await form.expectDialogClosed();
    expect(writes).toHaveLength(1);
    expect(writes[0]?.body).toEqual({
      description: 'Keep a set of filters.',
      name: 'Saved views (renamed elsewhere)',
      slug: 'saved-views',
      tags: ['productivity'],
      target: { period: '2026-Q4', stage: 'ALPHA' },
    });
    await features.expectPageLoaded('Saved views (renamed elsewhere)');
  });

  test('says a Feature deleted meanwhile is gone, writes nothing, and keeps the dialog', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    const model = createFeatureCatalogModel();
    await installFeatureCatalogAppMocks(page, model);
    await form.gotoEdit(SCHEDULED.slug, SCHEDULED.name);

    model.deleteFeature('scheduled-reports');
    await updateMswMocks(page, 'featureCatalog', model);
    await form.nameField().fill('Scheduled reports (weekly)');
    await form.submitButton('Update Feature').click();

    await expectErrorToast(page, 'Feature "scheduled-reports" not found');
    // Nothing was written, so that the update cannot bring the Feature back.
    expect(writes).toEqual([]);
    await form.expectDialogOpen('Edit Feature');
    await expect(form.nameField()).toHaveValue('Scheduled reports (weekly)');
  });
});

test.describe('what the API refuses an edit with', () => {
  test('says a slug that cannot be changed above the buttons, in the console’s words, and keeps the form', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const model = createFeatureCatalogModel();
    model.setNextProblem('updateFeature', {
      code: 'UpdateFeature.ImmutableSlug',
      detail: "a Feature's slug is immutable",
      status: 422,
    });
    await installFeatureCatalogAppMocks(page, model);
    await form.gotoEdit(SCHEDULED.slug, SCHEDULED.name);

    await form.nameField().fill('Scheduled reports (weekly)');
    await form.submitButton('Update Feature').click();

    await expect(form.refusal()).toContainText(
      'The slug of a feature cannot be changed.',
    );
    await expect(form.refusal()).toContainText('The feature was not saved');
    await expect(form.nameField()).toHaveValue('Scheduled reports (weekly)');
    await expect(page).toHaveURL(/\?mode=configure$/);

    // The refusal does not block the form: the next send is not refused, and takes it away.
    await form.submitButton('Update Feature').click();
    await form.expectDialogClosed();
    await expect(form.refusal()).toHaveCount(0);
    await features.expectPageLoaded('Scheduled reports (weekly)');
  });

  test('says a failure of the API in a toast and keeps the form, which can be sent again', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const model = createFeatureCatalogModel();
    model.setNextError('updateFeature', 500);
    await installFeatureCatalogAppMocks(page, model);
    await form.gotoEdit(SCHEDULED.slug, SCHEDULED.name);

    await form.nameField().fill('Scheduled reports (weekly)');
    await form.submitButton('Update Feature').click();

    await expectErrorToast(page);
    await form.expectDialogOpen('Edit Feature');
    await expect(form.nameField()).toHaveValue('Scheduled reports (weekly)');

    await form.submitButton('Update Feature').click();
    await features.expectPageLoaded('Scheduled reports (weekly)');
  });

  test('sends once however fast the button is pressed', async ({ page }) => {
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoEdit(SCHEDULED.slug, SCHEDULED.name);
    await form.nameField().fill('Scheduled reports (weekly)');

    await form.submitButton('Update Feature').dblclick();

    await form.expectDialogClosed();
    expect(writes).toHaveLength(1);
  });
});
