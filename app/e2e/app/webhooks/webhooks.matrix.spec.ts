import { expect, test } from '../_support/app-test';
import { WebhooksMatrixDriver } from '../_support/drivers/webhooks-matrix.driver';
import { startInLanguage } from '../_support/language';
import { installWebhooksAppMocks } from '../_support/mocks/install-webhooks-app-mocks';
import { WebhooksAppModel } from '../_support/model/webhooks-app-model';
import {
  createWebhooksMatrixModel,
  createWebhookWithoutFilterModel,
} from './webhooks.scenarios';

test('opens by the switch, reloads in matrix and returns from an edit head', async ({
  page,
}) => {
  await installWebhooksAppMocks(page, createWebhooksMatrixModel());
  const matrix = new WebhooksMatrixDriver(page);
  await matrix.openFromSwitch();
  await expect(page).toHaveURL(/view=matrix/);
  await page.reload();
  await expect(matrix.grid()).toBeVisible();
  await expect(matrix.group('Customers')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await matrix.edit('crm.example.com').click();
  await expect(page).toHaveURL(/webhooks\/ep_matrix_customers\/edit/);
  await expect(
    page.getByRole('textbox', { name: /^Webhook URL/ }),
  ).toBeVisible();
  await page.goBack();
  await expect(matrix.grid()).toBeVisible();
  await expect(matrix.view()).toHaveAttribute('aria-pressed', 'true');
});

test('both views retain their own searches and manually opened groups', async ({
  page,
}) => {
  await installWebhooksAppMocks(page, createWebhooksMatrixModel());
  const matrix = new WebhooksMatrixDriver(page);
  await page.goto('/integrations/webhooks');
  await page.getByPlaceholder('Search webhooks').fill('crm.example.com');
  await matrix.view().click();
  await matrix.openGroup('Customers');
  await matrix.search('CUSTOMER_UPDATED');
  await expect(matrix.row('CUSTOMER_UPDATED')).toBeVisible();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.getByPlaceholder('Search webhooks')).toHaveValue(
    'crm.example.com',
  );
  await matrix.view().click();
  await expect(matrix.searchField()).toHaveValue('CUSTOMER_UPDATED');
  await matrix.search('');
  await expect(matrix.group('Customers')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(matrix.group('Instances')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
});

test('intersects row search and unheard, restores manual groups, and keeps a global status', async ({
  page,
}) => {
  await installWebhooksAppMocks(page, createWebhooksMatrixModel());
  const matrix = new WebhooksMatrixDriver(page);
  await matrix.gotoMatrix();
  const status = page.getByRole('status');
  const initialStatus = await status.innerText();
  await matrix.openGroup('Customers');
  await matrix.search('INSTANCE_UPDATED');
  await expect(matrix.group('Instances')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(matrix.group('Customers')).toHaveCount(0);
  await matrix.group('Instances').click();
  await expect(matrix.row('INSTANCE_UPDATED')).toHaveCount(0);
  await matrix.onlyUnheard().click();
  await expect(page).toHaveURL(/unheard=true/);
  await expect(matrix.row('INSTANCE_UPDATED')).toBeVisible();
  await expect(status).toHaveText(initialStatus);
  await matrix.search('CUSTOMER_CREATED');
  await expect(matrix.grid()).toContainText(
    'No event without a webhook matches “CUSTOMER_CREATED”.',
  );
  await matrix.search('');
  await matrix.onlyUnheard().click();
  await expect(matrix.group('Customers')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(matrix.group('Instances')).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(matrix.row('CUSTOMER_CREATED')).toBeVisible();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page).not.toHaveURL(/view=|unheard=/);
  await expect(page.getByPlaceholder('Search webhooks')).toHaveValue('');
});

test('masks shared chat destinations and does not read details, messages or secrets on hover', async ({
  page,
}) => {
  await installWebhooksAppMocks(page, createWebhooksMatrixModel());
  const detailRequests: string[] = [];
  page.on('request', (request) => {
    if (/\/api\/webhooks\//.test(new URL(request.url()).pathname))
      detailRequests.push(new URL(request.url()).pathname);
  });
  const matrix = new WebhooksMatrixDriver(page);
  await matrix.gotoMatrix();
  await expect(matrix.grid().getByText('…1234')).toBeVisible();
  await expect(matrix.grid().getByText('…5678')).toBeVisible();
  await matrix.openGroup('Customers');
  await expect(matrix.row('CUSTOMER_CREATED')).toContainText('Received');
  await expect(matrix.row('CUSTOMER_DELETED')).toContainText(
    'Without a webhook',
  );
  await matrix.openGroup('Other events');
  await expect(matrix.row('com.kaiten.future_object.v1.created')).toContainText(
    'Unknown type',
  );
  await matrix.edit('crm.example.com').hover();
  await expect(matrix.grid()).toHaveAttribute(
    'aria-label',
    'Webhook event matrix',
  );
  expect(await matrix.grid().evaluate((node) => node.outerHTML)).not.toMatch(
    /https:|synthetic|\/services\/|signingSecret/,
  );
  expect(detailRequests).toEqual([]);
});

test('a null filter receives every offered event, with a truthful empty state', async ({
  page,
}) => {
  await installWebhooksAppMocks(page, createWebhookWithoutFilterModel());
  const matrix = new WebhooksMatrixDriver(page);
  await matrix.gotoMatrix();
  await matrix.openGroup('Customers');
  await expect(matrix.row('CUSTOMER_DELETED')).toContainText(
    'Received (every event)',
  );
  await matrix.onlyUnheard().click();
  await expect(matrix.grid()).toContainText(
    'All offered events are received by a webhook.',
  );
  await page.reload();
  await expect(matrix.onlyUnheard()).toBeChecked();
  await expect(matrix.grid()).toContainText(
    'All offered events are received by a webhook.',
  );
});

test('with no webhook uses the same empty state and hides matrix-only controls', async ({
  page,
}) => {
  await installWebhooksAppMocks(page, new WebhooksAppModel());
  const matrix = new WebhooksMatrixDriver(page);
  await matrix.gotoMatrix();
  await expect(page.getByText('No webhooks configured yet.')).toBeVisible();
  await expect(matrix.grid()).toHaveCount(0);
  await expect(matrix.onlyUnheard()).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveCount(0);
});

test('a full provider page warns that coverage may be incomplete', async ({
  page,
}) => {
  await installWebhooksAppMocks(
    page,
    new WebhooksAppModel({
      webhooks: Array.from({ length: 50 }, (_, index) => ({
        id: `ep_matrix_${index}`,
        url: `https://endpoint-${index}.example.com/events`,
        eventTypes: ['com.kaiten.customer.v1.created'],
      })),
    }),
  );
  const matrix = new WebhooksMatrixDriver(page);
  await matrix.gotoMatrix();
  await expect(
    page.getByText(/Only the first 50 webhooks are read/),
  ).toBeVisible();
  await matrix.search('CUSTOMER_CREATED');
  await expect(matrix.row('CUSTOMER_CREATED')).toContainText('50 webhooks');
});

test('the matrix reads and searches in French', async ({ page }) => {
  await startInLanguage(page, 'fr');
  await installWebhooksAppMocks(page, createWebhooksMatrixModel());
  const matrix = new WebhooksMatrixDriver(page);
  await matrix.gotoMatrix();
  await expect(matrix.view()).toHaveText('Matrice');
  await matrix.search('CLIENT_CREE');
  await expect(matrix.grid()).toContainText(
    'Aucun événement ne correspond à « CLIENT_CREE ».',
  );
  await matrix.search('client cree');
  await expect(matrix.row('CUSTOMER_CREATED')).toContainText('Client créé');
  // The picker search also accepts the canonical name in either locale.
  await matrix.search('CUSTOMER_DELETED');
  await expect(matrix.row('CUSTOMER_DELETED')).toContainText('Sans webhook');
  await matrix.onlyUnheard().click();
  await expect(matrix.onlyUnheard()).toBeChecked();
  await expect(matrix.row('CUSTOMER_DELETED')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('sans webhook');
});
