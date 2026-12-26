import { expect, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import {
  createFeatureCatalogModel,
  createUnusualValuesFeatureCatalogModel,
  UNUSUAL_FEATURES,
} from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// What the page of a Feature does with the values and the timings that the contract allows and
// the default scenario has none of: a history that is slow, an author known by an id alone, a
// note on several lines, a year below 1000, a word with no place to break it, and the marks of
// the timeline that tell a stage from a target.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

test.describe('a slow history', () => {
  test('leaves the page drawn and the timeline on its rows to be, until the entries come', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    // Held in the browser, in front of the mock API, so that the Feature itself is not slowed.
    await page.addInitScript(() => {
      const read = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const url =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        if (/\/features\/[^/]+\/history/.test(url)) {
          await new Promise((resolve) => setTimeout(resolve, 3000));
        }

        return read(input, init);
      };
    });

    await features.gotoFeature('single-sign-on', 'Single sign-on');

    await expect(
      page.getByRole('status', { name: 'Loading the timeline' }),
    ).toBeVisible();
    await expect(features.entries()).toHaveCount(0);
    await expect(features.field(features.detailsCard(), 'Slug')).toContainText(
      'single-sign-on',
    );

    await expect(features.entries()).toHaveCount(7, { timeout: 15_000 });
    await expect(
      page.getByRole('status', { name: 'Loading the timeline' }),
    ).toHaveCount(0);
  });
});

test.describe('the timeline, for values the default scenario has none of', () => {
  test('leaves out an author the API names by an id alone, and keeps the lines of a note', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(
      page,
      createUnusualValuesFeatureCatalogModel(),
    );

    await features.gotoFeature(
      UNUSUAL_FEATURES.oddEntries.slug,
      UNUSUAL_FEATURES.oddEntries.name,
    );

    const moved = features.entriesOfKind('moved');
    await expect(moved).toHaveCount(1);
    await expect(moved).not.toContainText(UNUSUAL_FEATURES.nameless);
    await expect(moved).not.toContainText('by');
    const note = moved.getByText('Line one');
    await expect(note).toHaveCSS('white-space', 'pre-line');
    expect(await note.evaluate((element) => element.textContent)).toBe(
      '“Line one\nLine two”',
    );
  });

  test('writes a month of a year below 1000 with its four digits, which no one reads as a day', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(
      page,
      createUnusualValuesFeatureCatalogModel(),
    );

    await features.gotoFeature(
      UNUSUAL_FEATURES.oddEntries.slug,
      UNUSUAL_FEATURES.oddEntries.name,
    );

    await expect(
      features.field(features.lifecycleCard(), 'Target'),
    ).toContainText('March 0027');
    await expect(features.entriesOfChange('set')).toContainText('March 0027');
  });

  test('marks a change of stage with the fill of the stage it reached, a target with a glyph, and says "becoming" to a screen reader only', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoFeature(
      FEATURES.targetPostponedTwice.slug,
      FEATURES.targetPostponedTwice.name,
    );

    // Created at Planned, then Alpha, then Beta: each is marked with the stage it reached.
    await expect(
      features.entriesOfKind('created').locator('[data-stage-mark]'),
    ).toHaveAttribute('data-stage-mark', 'PLANNED');
    const moved = features.entriesOfKind('moved');
    await expect(moved.first().locator('[data-stage-mark]')).toHaveAttribute(
      'data-stage-mark',
      'BETA',
    );
    await expect(moved.last().locator('[data-stage-mark]')).toHaveAttribute(
      'data-stage-mark',
      'ALPHA',
    );
    // A target has a glyph and no stage mark.
    const target = features.entriesOfKind('target').first();
    await expect(target.locator('[data-stage-mark]')).toHaveCount(0);
    await expect(target.locator('svg.lucide-target')).toHaveCount(1);
    // The arrow between two targets is not read: "becoming" is, for a screen reader only.
    const becoming = features
      .entriesOfChange('postponed')
      .first()
      .getByText('becoming');
    await expect(becoming).toHaveClass(/sr-only/);
    await expect(
      features.entriesOfChange('set').getByText('becoming'),
    ).toHaveCount(0);
  });
});

test.describe('values with no place to break a line', () => {
  test('stay in the window on the page of a Feature', async ({ page }) => {
    const features = new FeatureCatalogDriver(page);
    await page.setViewportSize({ height: 800, width: 1280 });
    await installFeatureCatalogAppMocks(
      page,
      createUnusualValuesFeatureCatalogModel(),
    );

    await features.gotoFeature(
      UNUSUAL_FEATURES.unbroken.slug,
      UNUSUAL_FEATURES.unbroken.name,
    );
    await features.expectEntryCount(3);

    // The title stays in the window. (The trail of the header, which every page shares, writes
    // the name too, and is not the page's to wrap.)
    const title = await features.title().boundingBox();
    expect((title?.x ?? 0) + (title?.width ?? 0)).toBeLessThanOrEqual(1280);
    // The two cards stay side by side, each in its own column, and the note stays in its card.
    const details = await features.detailsCard().boundingBox();
    const lifecycle = await features.lifecycleCard().boundingBox();
    expect((details?.x ?? 0) + (details?.width ?? 0)).toBeLessThanOrEqual(
      (lifecycle?.x ?? 0) + 1,
    );
    const note = await features
      .entriesOfKind('moved')
      .last()
      .getByText('x'.repeat(300))
      .boundingBox();
    const timeline = await features.timeline().boundingBox();
    expect((note?.x ?? 0) + (note?.width ?? 0)).toBeLessThanOrEqual(
      (timeline?.x ?? 0) + (timeline?.width ?? 0) + 1,
    );
    // The slug and the description stay in the details card.
    for (const label of ['Slug', 'Description']) {
      const value = await features
        .field(features.detailsCard(), label)
        .boundingBox();
      expect((value?.x ?? 0) + (value?.width ?? 0)).toBeLessThanOrEqual(
        (details?.x ?? 0) + (details?.width ?? 0) + 1,
      );
    }
  });

  test('stay in their column in the list', async ({ page }) => {
    const features = new FeatureCatalogDriver(page);
    await page.setViewportSize({ height: 800, width: 1280 });
    await installFeatureCatalogAppMocks(
      page,
      createUnusualValuesFeatureCatalogModel(),
    );

    await features.gotoList();

    await expect(features.rows()).toHaveCount(2);
    const name = await features
      .row(UNUSUAL_FEATURES.unbroken.name)
      .locator('a[data-row-link] p')
      .first()
      .boundingBox();
    expect((name?.x ?? 0) + (name?.width ?? 0)).toBeLessThanOrEqual(1280);
  });
});
