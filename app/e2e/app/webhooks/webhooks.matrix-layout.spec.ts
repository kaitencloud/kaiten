import { expect, test } from '../_support/app-test';
import {
  expectInside,
  expectNoHorizontalScroll,
} from '../_support/assertions/layout';
import { startInLanguage } from '../_support/language';
import { WebhooksMatrixDriver } from '../_support/drivers/webhooks-matrix.driver';
import { installWebhooksAppMocks } from '../_support/mocks/install-webhooks-app-mocks';
import { WebhooksAppModel } from '../_support/model/webhooks-app-model';
import { createWebhooksMatrixModel } from './webhooks.scenarios';

const widths = [375, 768, 820, 900, 1024, 1280, 1440];
const frameOf = (table: ReturnType<WebhooksMatrixDriver['grid']>) =>
  table.locator('xpath=ancestor::*[@data-slot="table-container"][1]');

for (const height of [900, 600]) {
  for (const count of [3, 50]) {
    test(`bounded desktop matrix with all groups open at 1280 x ${height}, ${count} webhooks`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height });
      const model =
        count === 3
          ? createWebhooksMatrixModel()
          : new WebhooksAppModel({
              webhooks: Array.from({ length: 50 }, (_, index) => ({
                id: `ep_${index}`,
                url: `https://endpoint-${index}.example.com/events`,
                eventTypes: ['com.kaiten.customer.v1.created'],
              })),
            });
      await installWebhooksAppMocks(page, model);
      const matrix = new WebhooksMatrixDriver(page);
      await matrix.gotoMatrix();
      for (const button of await matrix
        .grid()
        .locator('button[aria-expanded]')
        .all())
        await button.click();
      const frame = frameOf(matrix.grid());
      const dimensions = await frame.evaluate((node) => ({
        visible: node.clientHeight,
        full: node.scrollHeight,
      }));
      expect(dimensions.full).toBeGreaterThan(dimensions.visible);
      await frame.evaluate((node) => {
        node.scrollTop = node.scrollHeight;
      });
      await expect(matrix.searchField()).toBeInViewport({ ratio: 1 });
      await expect(matrix.view()).toBeInViewport({ ratio: 1 });
      await expect(matrix.grid().getByRole('link').first()).toBeInViewport({
        ratio: 1,
      });
      await expect(
        page.getByRole('group', { name: 'Matrix legend' }),
      ).toBeInViewport({ ratio: 1 });
      if (count === 50)
        await expect(
          matrix.grid().getByText(/Only the first 50 webhooks are read/),
        ).toBeInViewport({ ratio: 1 });
      expect(
        await page.evaluate(() => document.scrollingElement?.scrollTop),
      ).toBe(0);
    });
  }
}

for (const width of widths) {
  for (const language of ['en', 'fr'] as const) {
    for (const count of [3, 50]) {
      test(`matrix toolbar at ${width}px in ${language} with ${count} webhooks`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await startInLanguage(page, language);
        const model =
          count === 3
            ? createWebhooksMatrixModel()
            : new WebhooksAppModel({
                webhooks: Array.from({ length: count }, (_, index) => ({
                  id: `ep_${index}`,
                  url: `https://endpoint-${index}.example.com/events`,
                  eventTypes: ['com.kaiten.customer.v1.created'],
                })),
              });
        await installWebhooksAppMocks(page, model);
        const matrix = new WebhooksMatrixDriver(page);
        await page.goto('/integrations/webhooks');
        const toolbar = page.locator('[data-slot="filter-table-toolbar"]');
        const primary = page.getByRole('link', {
          name: /^(New Webhook|Nouveau webhook)$/,
        });
        await expect(primary).toBeVisible();
        await expectInside(toolbar, primary);
        const tableTop = (await frameOf(page.getByRole('table')).boundingBox())!
          .y;
        const tableOrder = await page
          .getByRole('link', { name: /^(Edit webhook|Modifier le webhook) / })
          .evaluateAll((links) =>
            links.map((link) => link.getAttribute('href')),
          );
        await matrix.view().click();
        await expect(matrix.grid()).toBeVisible();
        await expectInside(toolbar, primary);
        await expectInside(toolbar, matrix.view());
        await expectInside(toolbar, matrix.onlyUnheard());
        await expectNoHorizontalScroll(page, width);
        const label = page.getByText(
          language === 'en'
            ? 'Only events without a webhook'
            : 'Événements sans webhook uniquement',
          { exact: true },
        );
        expect((await label.boundingBox())!.height).toBeLessThanOrEqual(20);
        const matrixTop = (await frameOf(matrix.grid()).boundingBox())!.y;
        if (count === 50) {
          const caption = matrix
            .grid()
            .locator('[data-slot="webhook-matrix-caption"]');
          await expectInside(frameOf(matrix.grid()), caption.locator('span'));
          const captionBox = (await caption.boundingBox())!;
          const headBox = (await matrix
            .grid()
            .locator('thead tr')
            .last()
            .boundingBox())!;
          expect(captionBox.y + captionBox.height).toBeLessThanOrEqual(
            headBox.y + 1,
          );
        }
        if (width >= 1280) {
          expect(Math.abs(matrixTop - tableTop)).toBeLessThanOrEqual(1);
          expect((await toolbar.boundingBox())!.height).toBe(40);
        }
        const matrixOrder = await matrix
          .grid()
          .getByRole('link')
          .evaluateAll((links) =>
            links.map((link) => link.getAttribute('href')),
          );
        expect(matrixOrder.slice(0, tableOrder.length)).toEqual(tableOrder);
        await matrix.search('CUSTOMER_CREATED');
        await expect(matrix.row('CUSTOMER_CREATED')).toBeVisible();
        expect(
          (await frameOf(matrix.grid()).boundingBox())!.height,
        ).toBeLessThan(250);
      });
    }
  }
}

for (const height of [667, 812]) {
  for (const language of ['en', 'fr'] as const) {
    test(`matrix and legend remain reachable at 375 x ${height} in ${language}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 375, height });
      await startInLanguage(page, language);
      await installWebhooksAppMocks(page, createWebhooksMatrixModel());
      const matrix = new WebhooksMatrixDriver(page);
      await matrix.gotoMatrix();
      expect(
        (await frameOf(matrix.grid()).boundingBox())!.height,
      ).toBeGreaterThanOrEqual(256);
      const legend = page.getByRole('group', {
        name: /^(Matrix legend|Légende de la matrice)$/,
      });
      const items = legend.locator(
        ':scope > span, :scope > [data-slot="tooltip-trigger"]',
      );
      for (const item of await items.all()) await expectInside(legend, item);
      await legend.scrollIntoViewIfNeeded();
      const box = (await legend.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      await expectNoHorizontalScroll(page, 375);
    });
  }
}

for (const language of ['en', 'fr'] as const) {
  test(`matrix cell centres and toolbar gap align in ${language}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await startInLanguage(page, language);
    await installWebhooksAppMocks(page, createWebhooksMatrixModel());
    const matrix = new WebhooksMatrixDriver(page);
    await matrix.gotoMatrix();
    await matrix.openGroup(language === 'en' ? 'Customers' : 'Clients');
    const groupRow = matrix
      .group(language === 'en' ? 'Customers' : 'Clients')
      .locator('xpath=ancestor::tr');
    const groupCentres = await groupRow.getByRole('cell').evaluateAll((cells) =>
      cells.map((cell) => {
        const content = [...cell.children].find(
          (element) => getComputedStyle(element).position !== 'absolute',
        )!;
        const box = content.getBoundingClientRect();
        return box.y + box.height / 2;
      }),
    );
    expect(
      Math.max(...groupCentres) - Math.min(...groupCentres),
    ).toBeLessThanOrEqual(1);
    const centres = await matrix
      .row('CUSTOMER_CREATED')
      .getByRole('cell')
      .evaluateAll((cells) =>
        cells.map((cell) => {
          const box = cell.firstElementChild!.getBoundingClientRect();
          return box.y + box.height / 2;
        }),
      );
    expect(Math.max(...centres) - Math.min(...centres)).toBeLessThanOrEqual(1);
    const input = await matrix
      .searchField()
      .locator('xpath=ancestor::*[@data-slot="input-group"]')
      .boundingBox();
    const control = await matrix.onlyUnheard().boundingBox();
    expect(
      Math.abs(control!.x - input!.x - input!.width - 12),
    ).toBeLessThanOrEqual(1);
    const status = matrix.grid().getByRole('status');
    expect((await status.boundingBox())!.height).toBeLessThanOrEqual(16);
  });
}

test('focus reveals a head link past the sticky first column', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await installWebhooksAppMocks(page, createWebhooksMatrixModel());
  const matrix = new WebhooksMatrixDriver(page);
  await matrix.gotoMatrix();
  const frame = frameOf(matrix.grid());
  const link = matrix
    .grid()
    .getByRole('link', { name: 'Edit webhook crm.example.com' });
  await link.focus();
  const corner = (await matrix
    .grid()
    .getByRole('columnheader', { name: 'Event', exact: true })
    .boundingBox())!;
  const target = (await link.boundingBox())!;
  expect(target.x).toBeGreaterThanOrEqual(corner.x + corner.width);
  expect(await frame.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
});
