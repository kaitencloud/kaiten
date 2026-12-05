import {
  expect,
  expectErrorToast,
  expectToast,
  recordWrites,
  test,
} from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFormDriver } from '../_support/drivers/feature-form.driver';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { signInWithScopes } from '../_support/session-scopes';
import {
  createEmptyFeatureCatalogModel,
  createFeatureCatalogModel,
} from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// A Feature created from the list, in a dialog a route opens over it: what it asks, what it
// sends, where it lands, and what the API refuses it with. The model answers as the API does.
// A session that may not write a Feature sees none of it.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const WRITES = /^\/api\/features(\/.*)?$/;

// The instant the console is at: the year and the quarter a target starts from.
const TODAY = new Date('2026-08-15T10:00:00.000Z');

// The first page of the list of the default scenario, newest created first.
const NEWEST_FIRST = [
  'Scheduled reports',
  'Saved views',
  'Dashboard widgets',
  'AI summaries',
  'CSV export',
  'Dark mode',
  'Single sign-on',
  'Slack digest',
  'Audit log',
  FEATURES.longNameAndTwentyTags.name,
];

test.describe('creating a Feature', () => {
  test('creates one with its tags and its target from the list, and lands on its page, whose timeline says both', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();

    await form.openCreateDialog();
    await expect(page).toHaveURL('/catalog/features/new');
    await form.nameField().fill('Smart search');
    await expect(form.slugField()).toHaveValue('smart-search');
    await form.descriptionField().fill('Find anything in the console.');
    // One tag is picked among those other Features carry, two are typed.
    await form.tagsInput().fill('sec');
    await page.getByRole('option', { exact: true, name: 'security' }).click();
    await form.addTags('Search', 'ui-kit');
    expect(await form.chipTags()).toEqual(['security', 'search', 'ui-kit']);
    await form.aimAt({
      index: 'Q2',
      stage: 'Generally available',
      unit: 'Quarter',
      year: '2027',
    });
    await form.submitButton('Create Feature').click();

    await expect(page).toHaveURL('/catalog/features/smart-search');
    await features.expectPageLoaded('Smart search');
    await expectToast(page, 'Feature created successfully');
    await form.expectDialogClosed();
    expect(writes).toEqual([
      {
        body: {
          description: 'Find anything in the console.',
          name: 'Smart search',
          slug: 'smart-search',
          stage: 'PLANNED',
          tags: ['search', 'security', 'ui-kit'],
          target: { period: '2027-Q2', stage: 'GA' },
        },
        method: 'POST',
        pathname: '/api/features',
      },
    ]);
    // What the page says of the Feature that was just created.
    await expect(features.header().locator('[data-stage]')).toHaveText(
      'Planned',
    );
    const details = features.detailsCard();
    await expect(features.field(details, 'Slug')).toContainText('smart-search');
    await expect(features.field(details, 'Description')).toContainText(
      'Find anything in the console.',
    );
    await expect(features.field(details, 'Tags')).toContainText('search');
    await expect(features.field(details, 'Tags')).toContainText('security');
    await expect(features.field(details, 'Tags')).toContainText('ui-kit');
    await expect(
      features
        .field(features.lifecycleCard(), 'Target')
        .locator('[data-target-stage="GA"][data-target-period="2027-Q2"]'),
    ).toContainText('Generally available');
    // The timeline holds the two entries a creation with a target writes: the target set, above
    // the creation, which is at Planned.
    await features.expectEntryCount(2);
    await expect(features.entries().first()).toHaveAttribute(
      'data-change',
      'set',
    );
    await expect(
      features.entries().first().locator('[data-target-period]'),
    ).toHaveAttribute('data-target-period', '2027-Q2');
    await expect(features.entries().last()).toHaveAttribute(
      'data-kind',
      'created',
    );
    await expect(features.entries().last().locator('[data-stage]')).toHaveText(
      'Planned',
    );
    await expect(features.entries().first()).toContainText('by E2E Tester');
    await expect(features.entries().last()).toContainText('by E2E Tester');
  });

  test('lists the new Feature first, the list having been read again', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();
    await form.openCreateDialog();

    await form.nameField().fill('Smart search');
    await form.submitButton('Create Feature').click();
    await features.expectPageLoaded('Smart search');
    await page
      .getByRole('navigation', { name: 'breadcrumb' })
      .getByRole('link', { name: 'Features' })
      .click();

    await features.expectListLoaded();
    await expect(features.records()).toHaveText('Showing 1-10 of 12 records');
    expect((await features.names())[0]).toBe('Smart search');
    await expect(features.stageOf('Smart search')).toHaveText('Planned');
    await expect(features.targetOf('Smart search')).toHaveText('No target');
  });

  test('creates one at a stage other than Planned, which the dialog warns can never be deleted', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    await expect(form.stageSelect()).toContainText('Planned');
    await expect(
      form
        .dialog()
        .getByText(
          'A feature created at a stage other than Planned can never be deleted, only archived.',
        ),
    ).toBeVisible();
    await form.nameField().fill('Audit export');
    await form.choose(form.stageSelect(), 'Beta');
    await form.submitButton('Create Feature').click();

    await features.expectPageLoaded('Audit export');
    expect(writes.map((write) => write.body)).toEqual([
      {
        name: 'Audit export',
        slug: 'audit-export',
        stage: 'BETA',
        tags: [],
      },
    ]);
    await expect(features.header().locator('[data-stage]')).toHaveText('Beta');
    // Its history is the creation alone, at the stage it was created at.
    await features.expectEntryCount(1);
    await expect(features.entries().first()).toContainText('Created at stage');
    await expect(features.entries().first().locator('[data-stage]')).toHaveText(
      'Beta',
    );
  });

  test('proposes the quarter of the year that holds today for a target, and sends it as it is', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await page.clock.setFixedTime(TODAY);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    await form.nameField().fill('Smart search');
    await expect(form.yearField()).toHaveCount(0);
    await form.choose(form.targetStageSelect(), 'Alpha');

    await expect(form.unitSelect()).toContainText('Quarter');
    await expect(form.yearField()).toHaveValue('2026');
    await expect(form.indexSelect('Quarter')).toContainText('Q3');
    await form.submitButton('Create Feature').click();

    await features.expectPageLoaded('Smart search');
    expect(writes[0]?.body).toMatchObject({
      target: { period: '2026-Q3', stage: 'ALPHA' },
    });
    await expect(
      features.field(features.lifecycleCard(), 'Target'),
    ).toContainText('Q3 2026');
  });

  test('has no second select for a target in a year, and a month and a half to choose from', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    await form.nameField().fill('Smart search');
    await form.aimAt({ stage: 'Beta', unit: 'Year', year: '2028' });
    await expect(form.indexSelect('Quarter')).toHaveCount(0);
    await form.choose(form.unitSelect(), 'Month');
    await form.choose(form.indexSelect('Month'), 'March');
    await form.choose(form.unitSelect(), 'Half-year');
    await form.choose(form.indexSelect('Half-year'), 'H2');
    await form.submitButton('Create Feature').click();

    await features.expectPageLoaded('Smart search');
    expect(writes[0]?.body).toMatchObject({
      target: { period: '2028-H2', stage: 'BETA' },
    });
  });

  test('has the slug follow the name until the slug is typed in', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    await form.nameField().fill('Single Sign-On (SSO)');
    await expect(form.slugField()).toHaveValue('single-sign-on-sso');
    await form.slugField().fill('sso');
    await form.nameField().fill('Single sign-on for teams');
    await expect(form.slugField()).toHaveValue('sso');
    await form.slugField().fill('');
    await form.nameField().fill('Single sign-on for everyone');
    await expect(form.slugField()).toHaveValue('single-sign-on-for-everyone');
  });

  test('does not mark the slug while the name is being typed, though it is one letter long at first', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    await form.nameField().pressSequentially('S');

    await expect(form.slugField()).toHaveValue('s');
    await expect(form.slugField()).not.toHaveAttribute('aria-invalid', 'true');
  });
});

test.describe('the tags of a Feature that is created', () => {
  test('adds a tag by Enter and by a comma in lowercase, takes the last back with Backspace and any with its button', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    await form.tagsInput().pressSequentially('Beta');
    await form.tagsInput().press('Enter');
    await form.tagsInput().pressSequentially('early-access,docs,');
    expect(await form.chipTags()).toEqual(['beta', 'early-access', 'docs']);

    await form.tagsInput().press('Backspace');
    expect(await form.chipTags()).toEqual(['beta', 'early-access']);
    await form.removeTagButton('beta').click();
    expect(await form.chipTags()).toEqual(['early-access']);
    await expect(form.tagsInput()).toBeFocused();
  });

  test('says why a tag is refused under the input, keeps what was typed, and takes the reason back when it is edited', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    await form.tagsInput().pressSequentially('Not valid');
    await form.tagsInput().press('Enter');

    await expect(form.tagRefusal()).toHaveText(
      '“not valid” is not a valid tag. Use lowercase letters and digits, with single hyphens between words.',
    );
    await expect(form.tagsInput()).toHaveValue('Not valid');
    await expect(form.tagsInput()).toHaveAttribute('aria-invalid', 'true');
    expect(await form.chipTags()).toEqual([]);

    await form.tagsInput().press('Backspace');
    await expect(form.tagRefusal()).toHaveCount(0);
  });

  test('stops at twenty tags: the twentieth is taken and the twenty-first is refused', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    await form.addTags(
      ...Array.from({ length: 20 }, (_, index) => `tag-${index + 1}`),
    );
    expect(await form.chipTags()).toHaveLength(20);
    await expect(form.tagRefusal()).toHaveCount(0);

    await form.tagsInput().fill('one-more');
    await form.tagsInput().press('Enter');

    await expect(form.tagRefusal()).toHaveText(
      'A feature has at most 20 tags.',
    );
    expect(await form.chipTags()).toHaveLength(20);
    await expect(form.tagsInput()).toHaveValue('one-more');
  });

  test('does not lose a tag that was typed and not entered when the Feature is created', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    await form.nameField().fill('Smart search');
    await form.tagsInput().fill('beta');
    await form.submitButton('Create Feature').click();

    await features.expectPageLoaded('Smart search');
    expect(writes[0]?.body).toMatchObject({ tags: ['beta'] });
  });
});

test.describe('what the API refuses a new Feature with', () => {
  test('refuses a slug that another Feature has on the slug, keeps the dialog as it was typed, and creates the Feature once the slug is mended', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    await form.nameField().fill('Dark mode');
    await form.descriptionField().fill('A second dark mode.');
    await form.addTags('ui');
    await form.submitButton('Create Feature').click();

    await expect(form.slugTaken()).toBeVisible();
    await expect(form.slugField()).toHaveAttribute('aria-invalid', 'true');
    await expect(page).toHaveURL('/catalog/features/new');
    await expect(form.nameField()).toHaveValue('Dark mode');
    await expect(form.descriptionField()).toHaveValue('A second dark mode.');
    expect(await form.chipTags()).toEqual(['ui']);
    await expect(form.submitButton('Create Feature')).toBeDisabled();
    expect(writes).toHaveLength(1);

    await form.slugField().fill('dark-mode-2');

    await expect(form.slugTaken()).toHaveCount(0);
    await form.submitButton('Create Feature').click();
    await expect(page).toHaveURL('/catalog/features/dark-mode-2');
    expect(
      writes.map((write) => (write.body as { slug: string }).slug),
    ).toEqual(['dark-mode', 'dark-mode-2']);
  });

  test('refuses "new" as a slug, which would hide the Feature behind the page that creates one', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    await form.nameField().fill('New');
    await form.slugField().focus();
    await form.slugField().blur();

    await expect(form.slugField()).toHaveValue('new');
    await expect(
      form
        .dialog()
        .getByText(
          '“new” is reserved: it is the address of the page that creates a feature.',
        ),
    ).toBeVisible();
    await expect(form.submitButton('Create Feature')).toBeDisabled();
    expect(writes).toEqual([]);

    await form.slugField().fill('new-feature');
    await form.submitButton('Create Feature').click();

    await expect(page).toHaveURL('/catalog/features/new-feature');
    await features.expectPageLoaded('New');
  });

  test('says any other refusal in a toast, keeps the dialog, and sends the form again', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    const model = createFeatureCatalogModel();
    model.setNextError('createFeature', 500);
    await installFeatureCatalogAppMocks(page, model);
    await form.gotoNew();

    await form.nameField().fill('Smart search');
    await form.submitButton('Create Feature').click();

    await expectErrorToast(page);
    await expect(page).toHaveURL('/catalog/features/new');
    await expect(form.nameField()).toHaveValue('Smart search');
    await expect(form.submitButton('Create Feature')).toBeEnabled();

    await form.submitButton('Create Feature').click();

    await expect(page).toHaveURL('/catalog/features/smart-search');
    expect(writes).toHaveLength(2);
  });

  test('sends the form once however fast the button is pressed', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();
    await form.nameField().fill('Smart search');

    await form.submitButton('Create Feature').dblclick();

    await features.expectPageLoaded('Smart search');
    expect(writes).toHaveLength(1);
  });
});

test.describe('the empty organization', () => {
  test('creates its first Feature from the empty state, which then lists it', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createEmptyFeatureCatalogModel());
    await features.gotoList();

    await expect(features.empty()).toBeVisible();
    await features
      .empty()
      .getByRole('link', { name: 'Create Feature' })
      .click();
    await form.expectDialogOpen('New Feature');
    await form.nameField().fill('Smart search');
    await form.submitButton('Create Feature').click();

    await features.expectPageLoaded('Smart search');
    await features.expectEntryCount(1);
    await page
      .getByRole('navigation', { name: 'breadcrumb' })
      .getByRole('link', { name: 'Features' })
      .click();
    await features.expectNames(['Smart search']);
    await expect(features.empty()).toHaveCount(0);
  });
});

test.describe('the dialog is an address', () => {
  test('closes with the back button, with Escape and with Cancel, each leading back to the list', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();

    await form.openCreateDialog();
    await page.goBack();
    await form.expectDialogClosed();
    await expect(page).toHaveURL('/catalog/features');

    await form.openCreateDialog();
    await page.keyboard.press('Escape');
    await form.expectDialogClosed();
    await expect(page).toHaveURL('/catalog/features');

    await form.openCreateDialog();
    await form.dialog().getByRole('button', { name: 'Cancel' }).click();
    await form.expectDialogClosed();
    await expect(page).toHaveURL('/catalog/features');
    await expect(features.createLink()).toBeFocused();
  });

  test('opens over the list from its address, and again after a reload, with the list behind it', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await form.gotoNew();
    await expect(features.records()).toHaveText('Showing 1-10 of 11 records');
    await page.reload();

    await form.expectDialogOpen('New Feature');
    await expect(features.records()).toHaveText('Showing 1-10 of 11 records');
  });

  test('is a page of the Features in the title of the tab: New, Features, Catalog', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await form.gotoNew();

    await expect(page).toHaveTitle('New · Features · Catalog · Kaiten');
  });
});

test.describe('a session that may not write a Feature', () => {
  test('sees no way to create or to edit one, but the Features themselves', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await signInWithScopes(page, ['read:features']);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoList();

    await features.expectNames(NEWEST_FIRST);
    await expect(features.createLink()).toHaveCount(0);
    await expect(features.rowEditLink('Dark mode')).toHaveCount(0);
    await expect(
      page.getByRole('columnheader', { name: 'Actions' }),
    ).toHaveCount(0);

    await features.open('Dark mode');
    await features.expectPageLoaded('Dark mode');
    await expect(features.editLink()).toHaveCount(0);
    await expect(features.timeline()).toBeVisible();
  });

  test('is told so and sent back to the list from the address of the dialog that creates one', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await signInWithScopes(page, ['read:features']);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await page.goto('/catalog/features/new');

    await expect(page).toHaveURL('/catalog/features');
    await features.expectListLoaded();
    await form.expectDialogClosed();
    await expectErrorToast(page, "You don't have access to this action.");
  });

  test('is told so and sent back to the page from the address of the dialog that changes a Feature', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const { name, slug } = FEATURES.neverLeftPlannedWithTarget;
    await signInWithScopes(page, ['read:features']);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await page.goto(`/catalog/features/${slug}?mode=configure`);

    await expect(page).toHaveURL(`/catalog/features/${slug}`);
    await features.expectPageLoaded(name);
    await form.expectDialogClosed();
    await expectErrorToast(page, "You don't have access to this action.");
  });

  test('is offered both once the token carries the write scope', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await signInWithScopes(page, ['read:features', 'write:features']);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoList();

    await expect(features.createLink()).toBeVisible();
    await expect(features.rowEditLink('Dark mode')).toBeVisible();
    await form.openCreateDialog();
  });
});
