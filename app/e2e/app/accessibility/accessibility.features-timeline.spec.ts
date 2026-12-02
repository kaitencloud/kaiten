import { expect, test } from '../_support/app-test';
import { delayRequests } from '../_support/assertions/requests';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import {
  createFeatureCatalogModel,
  createLongHistoryFeatureCatalogModel,
} from '../feature-catalog/feature-catalog.scenarios';
import { FEATURES } from '../feature-catalog/feature-catalog.world';

// The timeline of a Feature is a list a screen reader counts and walks, whose dates are `<time>`
// elements that carry the instant: the date a person reads is the date a machine reads, whatever
// the language and the zone it is written in.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const SSO = FEATURES.targetPostponedTwice;

// The instants of the history of Single sign-on as the API serves it, newest first. The two entries
// of its creation share one: they are told apart by the order of recording, never by the date.
const SSO_INSTANTS = [
  '2026-03-09T13:00:00.000Z',
  '2026-02-16T09:30:00.000Z',
  '2026-02-02T15:30:00.000Z',
  '2026-01-12T10:00:00.000Z',
  '2025-12-15T11:00:00.000Z',
  '2025-11-03T09:00:00.000Z',
  '2025-11-03T09:00:00.000Z',
];

test.describe('the timeline of a Feature', () => {
  test('is an ordered list named Timeline, with an item for each entry of the history, in the order the API gave', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoFeature(SSO.slug, SSO.name);

    const list = page.getByRole('list', { name: 'Timeline' });
    await expect(list).toBeVisible();
    expect(await list.evaluate((element) => element.tagName)).toBe('OL');
    await expect(list.getByRole('listitem')).toHaveCount(SSO_INSTANTS.length);
    // Newest first, and the creation last: the order of the list is the order of the history.
    await expect(list.getByRole('listitem').first()).toContainText(
      'Target brought forward',
    );
    await expect(list.getByRole('listitem').last()).toContainText(
      'Created at stage',
    );
  });

  test('writes each date as a time element that carries the instant, and shows it as the language writes it', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoFeature(SSO.slug, SSO.name);

    await features.expectEntryCount(SSO_INSTANTS.length);
    // One date to each entry, and nothing but a time element is a date.
    await expect(features.entries().locator('time')).toHaveCount(
      SSO_INSTANTS.length,
    );
    for (const [position, instant] of SSO_INSTANTS.entries()) {
      await expect(
        features.entries().nth(position).locator('time'),
      ).toHaveAttribute('datetime', instant);
    }
    await expect(features.entries().first().locator('time')).toHaveText(
      'Mar 9, 2026, 01:00 PM',
    );
    await expect(features.entries().last().locator('time')).toHaveText(
      'Nov 3, 2025, 09:00 AM',
    );
  });

  test('keeps a time element in each item as it reads more, however long the history is', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(
      page,
      createLongHistoryFeatureCatalogModel(),
    );

    await features.gotoFeature('report-builder', 'Report builder');
    await features.loadMore().click();
    await features.expectEntryCount(100);

    await expect(features.entries().locator('time')).toHaveCount(100);
    await expect(features.entries().locator('time[datetime]')).toHaveCount(100);
  });
});

test.describe('the timeline of a Feature, used with the keyboard', () => {
  test('keeps the focus on "Load more" while a page is read, announces what came, and takes the focus when the last page is read and the button goes', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await delayRequests(page, {
      methods: ['GET'],
      ms: 600,
      pathname: /\/history$/,
    });
    await installFeatureCatalogAppMocks(
      page,
      createLongHistoryFeatureCatalogModel(),
    );
    await features.gotoFeature('report-builder', 'Report builder');
    await features.expectEntryCount(50);

    await features.loadMore().focus();
    await page.keyboard.press('Enter');

    // The page is on its way: the button reads as disabled, and the keyboard is still on it.
    await expect(features.loadMore()).toHaveAttribute('aria-disabled', 'true');
    await expect(features.loadMore()).toBeFocused();
    await features.expectEntryCount(100);
    await expect(features.loadMore()).toBeFocused();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: '50 more entries loaded. 100 in all.' }),
    ).toHaveCount(1);

    // The last page: the button goes with it, and the focus goes to the timeline, so that the
    // next Tab does not start again from the top of the page.
    await page.keyboard.press('Enter');
    await features.expectEntryCount(125);
    await expect(features.loadMore()).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Timeline' })).toBeFocused();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: '25 more entries loaded. 125 in all.' }),
    ).toHaveCount(1);
  });

  test('takes the focus when "Retry" starts the read again and goes with the refusal', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const model = createFeatureCatalogModel();
    model.setNextProblem('listFeatureHistory', {
      code: 'ListFeatureHistory.Unavailable',
      detail: 'The history could not be read right now.',
      status: 503,
    });
    await delayRequests(page, {
      methods: ['GET'],
      ms: 600,
      pathname: /\/history$/,
    });
    await installFeatureCatalogAppMocks(page, model);
    await page.goto(`/catalog/features/${SSO.slug}`);
    await expect(features.timelineError()).toBeVisible();

    await features
      .timelineError()
      .getByRole('button', { name: 'Retry' })
      .focus();
    await page.keyboard.press('Enter');

    await expect(
      page.getByRole('status', { name: 'Loading the timeline' }),
    ).toBeVisible();
    await expect(page.getByRole('group', { name: 'Timeline' })).toBeFocused();
    await features.expectEntryCount(SSO_INSTANTS.length);
    await expect(page.getByRole('group', { name: 'Timeline' })).toBeFocused();
  });
});
