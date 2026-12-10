import {
  expect,
  expectErrorToast,
  expectToast,
  recordWrites,
  test,
} from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { updateMswMocks } from '../_support/mocks/install-app-mocks';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { createFeatureCatalogModel } from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// A Feature changed in place on its page, one value at a time: its name in the title, its
// description, its tags and its target. Each save sends the Feature as it stands with the one
// change, on top of the Feature as the API holds it; what the timeline records when the target
// changes and what it does not; and what the API refuses an edit with. The model answers as
// the API does.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const WRITES = /^\/api\/features(\/.*)?$/;

const SAVED_VIEWS = FEATURES.neverLeftPlannedWithTarget;
const SCHEDULED = FEATURES.noDescriptionNoTag;

// Saved views as the update restates it.
const SAVED_VIEWS_BODY = {
  description: 'Name a set of filters and come back to it.',
  name: 'Saved views',
  slug: 'saved-views',
  tags: ['productivity'],
  target: { period: '2026-05', stage: 'ALPHA' },
};

test.describe('changing the details of a Feature', () => {
  test('renames it from its title, then changes its description and its tags, each sending the Feature as it stands with the one change', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(SAVED_VIEWS.slug, SAVED_VIEWS.name);
    await features.expectEntryCount(2);

    await features.rename('Saved views for teams');
    await features.expectPageLoaded('Saved views for teams');
    await features.editDescription('Keep a set of filters per team.');
    await expectToast(page, 'Change saved: Description');
    await features.editTags({ add: ['filters'] });
    await expectToast(page, 'Change saved: Tags');

    await expect.poll(() => writes.length).toBe(3);
    expect(writes).toEqual([
      {
        body: { ...SAVED_VIEWS_BODY, name: 'Saved views for teams' },
        method: 'PUT',
        pathname: '/api/features/saved-views',
      },
      {
        body: {
          ...SAVED_VIEWS_BODY,
          description: 'Keep a set of filters per team.',
          name: 'Saved views for teams',
        },
        method: 'PUT',
        pathname: '/api/features/saved-views',
      },
      {
        body: {
          ...SAVED_VIEWS_BODY,
          description: 'Keep a set of filters per team.',
          name: 'Saved views for teams',
          tags: ['filters', 'productivity'],
        },
        method: 'PUT',
        pathname: '/api/features/saved-views',
      },
    ]);
    // No body carries a stage: it changes only by a change of stage.
    for (const { body } of writes) {
      expect(Object.keys(body ?? {})).not.toContain('stage');
    }
    await expect(features.descriptionEditor()).toHaveText(
      'Keep a set of filters per team.',
    );
    await expect(features.tagsEditor()).toContainText('filters');
    await expect(features.tagsEditor()).toContainText('productivity');
    await expect(features.targetEditor()).toContainText('May 2026');
    // A change of the name, the description or the tags writes no entry of the history.
    await features.expectEntryCount(2);
    // The title of the tab reads the name when the page is loaded: it has the new one then.
    await page.reload();
    await features.expectPageLoaded('Saved views for teams');
    await expect(page).toHaveTitle(
      'Saved views for teams · Features · Catalog · Kaiten',
    );
  });

  test('lists the new name where the list says it, and the new tags', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(SAVED_VIEWS.slug, SAVED_VIEWS.name);

    await features.rename('Saved views for teams');
    await features.expectPageLoaded('Saved views for teams');
    await features.editTags({ add: ['teams'] });
    await expectToast(page, 'Change saved: Tags');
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

  test('sends a description that was emptied as absent, and the page offers to add one', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(
      FEATURES.gaWithRelease.slug,
      FEATURES.gaWithRelease.name,
    );

    await features.editDescription('');

    await expectToast(page, 'Change saved: Description');
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]?.body).toEqual({
      name: 'CSV export',
      slug: 'csv-export',
      tags: ['export', 'reporting'],
    });
    await expect(features.descriptionEditor()).toHaveText('Add a description');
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
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(
      FEATURES.gaWithRelease.slug,
      FEATURES.gaWithRelease.name,
    );

    await features.editTags({ remove: ['export'] });

    await expectToast(page, 'Change saved: Tags');
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]?.body).toMatchObject({ tags: ['reporting'] });
    await expect(features.tagsEditor()).not.toContainText('export');
  });

  test('puts the previous value back from the toast, with a second write', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(SAVED_VIEWS.slug, SAVED_VIEWS.name);

    await features.editDescription('Keep a set of filters.');
    await page
      .locator('[data-sonner-toast]')
      .filter({ hasText: 'Change saved: Description' })
      .getByRole('button', { name: 'Undo' })
      .click();

    await expect.poll(() => writes.length).toBe(2);
    expect(writes.map(({ body }) => body)).toEqual([
      { ...SAVED_VIEWS_BODY, description: 'Keep a set of filters.' },
      SAVED_VIEWS_BODY,
    ]);
    await expect(features.descriptionEditor()).toHaveText(
      'Name a set of filters and come back to it.',
    );
  });

  test('sends nothing for a draft dropped with Escape', async ({ page }) => {
    const features = new FeatureCatalogDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(SAVED_VIEWS.slug, SAVED_VIEWS.name);

    await features
      .inline()
      .typeDraft('Edit description', 'Something else entirely.');
    await features.inline().discard('Edit description');

    await expect(features.descriptionEditor()).toHaveText(
      'Name a set of filters and come back to it.',
    );
    expect(writes).toEqual([]);
  });
});

test.describe('changing the target of a Feature', () => {
  test('sets it, postpones it, brings it forward, changes its stage and removes it, each time the entry the API writes', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(SCHEDULED.slug, SCHEDULED.name);
    await features.expectEntryCount(1);
    const target = () => features.targetEditor();

    // 1. A target for a Feature that had none: "Target set".
    await features.aimAt({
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
    await features.aimAt({ index: 'Q3', stage: 'Generally available' });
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
    await features.aimAt({ index: 'Q2', stage: 'Generally available' });
    await features.expectEntryCount(4);
    await expect(features.entriesOfChange('broughtForward')).toHaveCount(1);
    await expect(target()).toContainText('Q2 2027');

    // 4. Another stage aimed at: "Target changed", whatever the period.
    await features.aimAt({ stage: 'Beta' });
    await features.expectEntryCount(5);
    await expect(features.entriesOfChange('changed')).toHaveCount(1);
    await expect(
      features.entriesOfChange('changed').locator('[data-target-stage="BETA"]'),
    ).toHaveCount(1);
    expect(writes[3]?.body).toMatchObject({
      target: { period: '2027-Q2', stage: 'BETA' },
    });

    // 5. No target any more: "Target removed", and the body has none.
    const editor = await features.openTargetEditor();
    await features.chooseInTarget(editor, 'Target stage', 'No target');
    await expect(editor.getByLabel('Year', { exact: true })).toHaveCount(0);
    await editor.getByRole('button', { exact: true, name: 'Save' }).click();
    await expect(editor).toBeHidden();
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

  test('moves a target to a half of the year, in the units the editor offers', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(SAVED_VIEWS.slug, SAVED_VIEWS.name);

    // It opens on what the Feature has: Alpha, in May 2026.
    const editor = await features.openTargetEditor();
    await expect(features.targetSelect(editor, 'Target stage')).toContainText(
      'Alpha',
    );
    await expect(features.targetSelect(editor, 'Unit')).toContainText('Month');
    await expect(editor.getByLabel('Year', { exact: true })).toHaveValue(
      '2026',
    );
    await expect(features.targetSelect(editor, 'Month')).toContainText('May');

    await features.fillTarget(editor, {
      index: 'H2',
      stage: 'Beta',
      unit: 'Half-year',
      year: '2027',
    });
    await editor.getByRole('button', { exact: true, name: 'Save' }).click();

    await expectToast(page, 'Change saved: Target');
    expect(writes[0]?.body).toMatchObject({
      target: { period: '2027-H2', stage: 'BETA' },
    });
    await expect(features.entriesOfChange('postponed')).toHaveCount(0);
    await expect(features.entriesOfChange('changed')).toHaveCount(1);
    await expect(features.targetEditor()).toContainText('H2 2027');
  });

  test('refuses a year that is not four digits, and saves nothing', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(SAVED_VIEWS.slug, SAVED_VIEWS.name);

    const editor = await features.openTargetEditor();
    await editor.getByLabel('Year', { exact: true }).fill('27');

    await expect(
      editor.getByText('Enter a year with four digits, such as 2027.'),
    ).toBeVisible();
    await expect(
      editor.getByRole('button', { exact: true, name: 'Save' }),
    ).toBeDisabled();
    await features.inline().discard('Edit target');
    expect(writes).toEqual([]);
  });

  test('keeps the Feature at its stage: no stage is sent when the target moves', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(
      FEATURES.targetPostponedTwice.slug,
      FEATURES.targetPostponedTwice.name,
    );

    await features.rename('Single sign-on (SSO)');
    await features.expectPageLoaded('Single sign-on (SSO)');

    await expect.poll(() => writes.length).toBe(1);
    expect(Object.keys(writes[0]?.body ?? {})).not.toContain('stage');
    await expect(features.header().locator('[data-stage]')).toHaveText('Beta');
  });
});

test.describe('what another tab does meanwhile', () => {
  test('keeps what it changed in what this edit did not touch', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const writes = recordWrites(page, WRITES);
    const model = createFeatureCatalogModel();
    await installFeatureCatalogAppMocks(page, model);
    await features.gotoFeature(SAVED_VIEWS.slug, SAVED_VIEWS.name);

    // Another tab renames the Feature and moves its target, after the page read it.
    model.updateFeature('saved-views', {
      name: 'Saved views (renamed elsewhere)',
      slug: 'saved-views',
      tags: ['productivity'],
      target: { period: '2026-Q4', stage: 'ALPHA' },
    });
    await updateMswMocks(page, 'featureCatalog', model);
    await features.editDescription('Keep a set of filters.');

    await expectToast(page, 'Change saved: Description');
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

  test('says a Feature deleted meanwhile is gone, writes nothing, and puts the value back', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const writes = recordWrites(page, WRITES);
    const model = createFeatureCatalogModel();
    await installFeatureCatalogAppMocks(page, model);
    await features.gotoFeature(SAVED_VIEWS.slug, SAVED_VIEWS.name);

    model.deleteFeature('saved-views');
    await updateMswMocks(page, 'featureCatalog', model);
    await features.editDescription('Keep a set of filters.');

    await expectErrorToast(page, 'Feature "saved-views" not found');
    // Nothing was written, so that the update cannot bring the Feature back.
    expect(writes).toEqual([]);
    await expect(features.descriptionEditor()).toHaveText(
      'Name a set of filters and come back to it.',
    );
  });
});

test.describe('what the API refuses an edit with', () => {
  test('says a located refusal in the API’s words and puts the value back', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const model = createFeatureCatalogModel();
    model.setNextProblem('updateFeature', {
      code: 'UpdateFeature.ImmutableSlug',
      detail: "a Feature's slug is immutable",
      status: 422,
    });
    await installFeatureCatalogAppMocks(page, model);
    await features.gotoFeature(SAVED_VIEWS.slug, SAVED_VIEWS.name);

    await features.editTags({ add: ['filters'] });

    await expectErrorToast(page);
    await expect(features.tagsEditor()).not.toContainText('filters');
    await expect(features.tagsEditor()).toContainText('productivity');
  });

  test('says a failure of the API in a toast, puts the value back, and the same edit can be made again', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const model = createFeatureCatalogModel();
    model.setNextError('updateFeature', 500);
    await installFeatureCatalogAppMocks(page, model);
    await features.gotoFeature(SCHEDULED.slug, SCHEDULED.name);

    await features.editDescription('Every Monday, a summary by e-mail.');
    await expectErrorToast(page);
    await expect(features.descriptionEditor()).toHaveText('Add a description');

    await features.editDescription('Every Monday, a summary by e-mail.');
    await expectToast(page, 'Change saved: Description');
    await expect(features.descriptionEditor()).toHaveText(
      'Every Monday, a summary by e-mail.',
    );
  });
});
