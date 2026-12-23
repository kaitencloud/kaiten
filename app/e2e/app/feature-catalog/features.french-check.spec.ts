import { expect, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFormDriver } from '../_support/drivers/feature-form.driver';
import { startInLanguage } from '../_support/language';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import {
  expectReadInFrench,
  leaksOf,
  whatIsSaid,
  writtenByTheApi,
} from './feature-catalog.french';
import { createFeatureCatalogModel } from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// A French screen holds no key and no English. The check that says so (`feature-catalog.french.ts`)
// reads what a screen shows, with what the API wrote cut out, and looks for a key, for a text of
// the console in English and for the words French never writes for a Feature. It is held here to
// find what it is made to find: a check that finds nothing in French proves nothing unless it finds
// the English of the same screens.

test.use({ timezoneId: 'UTC' });

// What the API wrote in the default scenario: names, descriptions, tags, notes, authors, Releases.
const WRITTEN = writtenByTheApi(createFeatureCatalogModel());

test.describe('the list and the pages of the Features, read in French', () => {
  test.beforeEach(async ({ page }) => {
    await startInLanguage(page, 'fr');
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
  });

  test('hold no key and no English: not the list, nor where a search keeps no row, nor the page of any kind of Feature', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const main = page.locator('main');

    await features.gotoList('Fonctionnalités');
    await expect(features.rows().first()).toBeVisible();
    await expectReadInFrench(main, WRITTEN);
    await features.searchField('Nom ou slug').fill('introuvable');
    await expect(features.filteredEmpty()).toBeVisible();
    await expectReadInFrench(main, WRITTEN);

    // The richest timeline, a Release that was deleted, nothing optional, an entry the timeline
    // has no sentence for yet, a target that changed stage, and a Release that is linked.
    for (const { name, slug } of [
      FEATURES.targetPostponedTwice,
      FEATURES.archivedWithDeletedRelease,
      FEATURES.noDescriptionNoTag,
      FEATURES.carriedEntry,
      FEATURES.targetChangedStage,
      FEATURES.gaWithRelease,
    ]) {
      await features.gotoFeature(slug, name);
      await expect(features.entries().first()).toBeVisible();
      await expectReadInFrench(main, WRITTEN);
    }
  });
});

test.describe('the check that nothing is left in English', () => {
  test('finds the English of the list and of a page that are read in English', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoList();
    await expect(features.rows().first()).toBeVisible();
    const list = leaksOf(await page.locator('main').innerText(), WRITTEN);
    await features.gotoFeature('single-sign-on', 'Single sign-on');
    await expect(features.entries().first()).toBeVisible();
    const detail = leaksOf(await page.locator('main').innerText(), WRITTEN);

    expect(list).toEqual(
      expect.arrayContaining([
        'the English text "Create Feature"',
        'the English text "Rows per page"',
        'the English text "No target"',
      ]),
    );
    expect(detail).toEqual(
      expect.arrayContaining([
        'the English text "Moved from"',
        'the English text "Lifecycle"',
        'the English text "Target postponed"',
      ]),
    );
  });

  test('finds the English a field says in its placeholder, which no text of the screen holds', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    const said = await whatIsSaid(form.dialog());

    expect(said).toContain('What this feature does for your customers');
    expect(leaksOf(said, WRITTEN)).toContain(
      'the English text "What this feature does for your customers"',
    );
  });

  test('reads nothing as no French screen, so that a part not drawn yet is waited for', async ({
    page,
  }) => {
    await page.setContent('<div id="empty"></div>');

    await expect(
      expectReadInFrench(page.locator('#empty'), [], { timeout: 500 }),
    ).rejects.toThrow('the French screen holds a key or a text in English');
    expect(leaksOf('', [])).toEqual([]);
  });

  test('finds the key a screen draws for a text it cannot find', () => {
    expect(leaksOf('Créer Pages.Features.List.new', [])).toContain(
      'the key Pages.Features.List.new',
    );
    // A version, a sentence that ends a group's name with a full stop and a dotted number are no key.
    const noKey = leaksOf('La version 1.3.0 de Pages. Voir Features.', []);
    expect(noKey.filter((leak) => leak.startsWith('the key'))).toEqual([]);
  });

  test('finds English however it is cased, one word of it, and a word whose French twin only starts with it', () => {
    expect(leaksOf('CREATE FEATURE', [])).toContain(
      'the English text "Create Feature"',
    );
    // "Name" is a word only of a code sample in the French texts, and "Archiver" starts with
    // "Archive": neither makes the English word French.
    expect(leaksOf('Name', [])).toContain('the English text "Name"');
    expect(leaksOf('Archive', [])).toContain('the English text "Archive"');
    expect(leaksOf('Unit', [])).toContain('the English text "Unit"');
    expect(leaksOf('Nom Archiver Unité Bêta', [])).toEqual([]);
  });

  test('finds an English word that no French text holds, and the words French never writes for a Feature', () => {
    expect(leaksOf('Cette étape is not planifiée', [])).toEqual(
      expect.arrayContaining([
        'the English word "is"',
        'the English word "not"',
      ]),
    );
    expect(leaksOf('Passée de Alpha to Bêta, by Ada, was Q1', [])).toEqual(
      expect.arrayContaining([
        'the English word "to"',
        'the English word "by"',
        'the English word "was"',
      ]),
    );
    expect(leaksOf('Une feature au stade alpha', [])).toEqual(
      expect.arrayContaining([
        'the word "feature", which French never writes for this',
        'the word "stade", which French never writes for this',
      ]),
    );
  });

  test('leaves what the API wrote as it came, English words and the words of a Feature included', () => {
    const description = 'Export the data of the feature with this stage';

    expect(leaksOf(`Description ${description}`, [description])).toEqual([]);
    expect(leaksOf(`Description ${description}`, [])).not.toEqual([]);
  });
});
