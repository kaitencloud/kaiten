import type { Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import { CustomerDetailDriver } from '../_support/drivers/customer-detail.driver';
import { CustomerFormDriver } from '../_support/drivers/customer-form.driver';
import { CustomersListDriver } from '../_support/drivers/customers-list.driver';
import { EntitlementFormDriver } from '../_support/drivers/entitlement-form.driver';
import { FeatureFlagFormDriver } from '../_support/drivers/feature-flag-form.driver';
import { FeatureFlagsListDriver } from '../_support/drivers/feature-flags-list.driver';
import { GuidedToursDriver } from '../_support/drivers/guided-tours.driver';
import { InstanceFormDriver } from '../_support/drivers/instance-form.driver';
import { LicenseDetailDriver } from '../_support/drivers/license-detail.driver';
import { ServiceAccountsDriver } from '../_support/drivers/service-accounts.driver';
import {
  buildCustomer,
  buildEntitlement,
  buildLicense,
} from '../_support/fixtures';
import { startInLanguage, startWithWorkAreas } from '../_support/language';
import { installFlagEvaluations } from '../_support/mocks/install-app-mocks';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installConnectorAppMocks } from '../_support/mocks/install-connector-app-mocks';
import { installCustomerAppMocks } from '../_support/mocks/install-customer-app-mocks';
import { installDashboardAppMocks } from '../_support/mocks/install-dashboard-app-mocks';
import { installEntitlementAppMocks } from '../_support/mocks/install-entitlement-app-mocks';
import { installFeatureFlagAppMocks } from '../_support/mocks/install-feature-flag-app-mocks';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { installReleaseManagementAppMocks } from '../_support/mocks/install-release-management-app-mocks';
import {
  answerTokenCreation,
  installServiceAccountAppMocks,
} from '../_support/mocks/install-service-account-app-mocks';
import { InstanceAppModel } from '../_support/model/instance-app-model';
import { LicenseAppModel } from '../_support/model/license-app-model';
import { ServiceAccountAppModel } from '../_support/model/service-account-app-model';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import { createStripeConnectorModels } from '../connectors/connectors.scenarios';
import { createEmptyCustomersModel } from '../customers/customers.scenarios';
import {
  createCalmDashboardModel,
  createDashboardBillingModel,
} from '../dashboard/dashboard.scenarios';
import { createEmptyEntitlementsModel } from '../entitlements/entitlements.scenarios';
import { createEmptyFeatureFlagsModel } from '../feature-flags/feature-flags.scenarios';
import { createEmptyInstancesModel } from '../instances/instances.scenarios';
import { createReleaseManagementReadModel } from '../release-management/release-management.scenarios';

const WELCOME_TOUR = 'Kaiten in two minutes';

/** An entry of the side navigation, which a page may link to as well. */
const navEntry = (page: Page, name: string) =>
  page.getByRole('link', { name, exact: true }).first();

test('neither the question nor the tours are there where the onboarding is off', async ({
  page,
}) => {
  const tours = new GuidedToursDriver(page);
  await installCustomerAppMocks(page, createEmptyCustomersModel());
  await page.goto('/customers');

  await expect(page.getByRole('link', { name: 'New Customer' })).toBeVisible();
  await expect(tours.question()).toBeHidden();
  await expect(tours.menuButton()).toHaveCount(0);
});

/** An organization with the onboarding on, whose tours may pass by the dashboard. */
async function installOnboarding(page: Page) {
  await installFlagEvaluations(page, { onboarding: true });
  await installDashboardAppMocks(page, createCalmDashboardModel());
}

test.describe('the question about what the person comes to do', () => {
  test.beforeEach(async ({ page }) => {
    await installOnboarding(page);
    await installCustomerAppMocks(page, createEmptyCustomersModel());
  });

  test('takes an answer, or takes it back, and starts with the map of the console', async ({
    page,
  }) => {
    const tours = new GuidedToursDriver(page);
    await page.goto('/customers');

    await expect(tours.question()).toBeVisible();
    await expect(tours.startButton()).toBeDisabled();

    await tours.area('Look after customers').click();
    await tours.area('Build the offer').click();
    await expect(tours.area('Look after customers')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Ticked by mistake: a second click takes it back.
    await tours.area('Build the offer').click();
    await expect(tours.area('Build the offer')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await tours.startButton().click();

    await expect(tours.question()).toBeHidden();
    await tours.expectStep('Welcome to Kaiten');
    await expect(page).toHaveURL('/dashboard');
    // The dialog gave the focus back before the tour took it.
    await expect(tours.nextButton('Welcome to Kaiten')).toBeFocused();

    await page.reload();
    await expect(tours.menuButton()).toBeVisible();
    await expect(tours.question()).toBeHidden();
  });

  test('may be passed, is not asked again, and waits in the menu', async ({
    page,
  }) => {
    const tours = new GuidedToursDriver(page);
    await page.goto('/customers');
    await expect(tours.question()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tours.question()).toBeHidden();
    await tours.expectNoStep();

    await page.reload();
    await tours.changeAnswer();
    await tours.area('Connect our product').click();
    await page.getByRole('button', { name: 'Explore on my own' }).click();
    await expect(tours.question()).toBeHidden();
    await tours.expectNoStep();

    await tours.changeAnswer();
    await expect(tours.area('Connect our product')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('gives the tour of the new answer, not the map again, to a person who changes it', async ({
    page,
  }) => {
    const tours = new GuidedToursDriver(page);
    await startWithWorkAreas(page, ['offer']);
    await page.goto('/customers');

    await tours.changeAnswer();
    await tours.area('Build the offer').click();
    await tours.area('Look after customers').click();
    await tours.startButton().click();

    await tours.expectStep('A customer, an instance, a license');
  });

  test('offers billing only where it is on, and billing has its tour', async ({
    page,
  }) => {
    const tours = new GuidedToursDriver(page);
    await page.goto('/customers');
    await expect(tours.area('Connect our product')).toBeVisible();
    await expect(tours.area('Manage billing')).toHaveCount(0);

    await installBillingAppMocks(page, createDashboardBillingModel());
    await page.reload();
    await tours.area('Manage billing').click();
    await tours.startButton().click();

    await tours.expectStep('Welcome to Kaiten');
  });

  test('is asked in French, and so is the first step', async ({ page }) => {
    const tours = new GuidedToursDriver(page);
    await startInLanguage(page, 'fr');
    await page.goto('/customers');

    const question = page.getByRole('dialog', {
      name: 'Que venez-vous faire dans Kaiten ?',
    });
    await question.getByRole('button', { name: /^Construire l’offre/ }).click();
    await question.getByRole('button', { name: 'Lancer le parcours' }).click();

    await tours.expectStep('Bienvenue dans Kaiten', '1 / 9');
    await expect(
      tours
        .step('Bienvenue dans Kaiten')
        .getByRole('button', { name: 'Suivant' }),
    ).toBeVisible();
  });
});

test.describe('the map of the console', () => {
  test.beforeEach(async ({ page }) => {
    await installOnboarding(page);
    await installCustomerAppMocks(page, createEmptyCustomersModel());
  });

  test('goes round without billing, then leads to the tour of what the person ticked', async ({
    page,
  }) => {
    const tours = new GuidedToursDriver(page);
    await page.goto('/customers');
    await tours.area('Look after customers').click();
    await tours.startButton().click();

    const titles = [
      'Welcome to Kaiten',
      'One view per job',
      'What you sell, described once',
      'Each customer, and what they have',
      'Flags that know the contract',
      'Which version runs, for whom, where',
      'Your code and your agents read the same model',
      'Who changed what, and when',
    ];
    for (const [index, title] of titles.entries()) {
      await tours.expectStep(title, `${index + 1} / 9`);
      await tours.next(title);
    }
    await tours.expectStep('Your turn', '9 / 9');
    // It showed everything from the dashboard, and opened nothing.
    await expect(page).toHaveURL('/dashboard');

    await expect(tours.nextTourButton()).toHaveText(
      'Next tour: Create your first customer',
    );
    await tours.nextTourButton().click();
    await tours.expectStep('A customer, an instance, a license');
    await expect(tours.step('Your turn')).toHaveCount(0);
  });

  test('stops at the invoices where billing is on, and leads to the tour of billing', async ({
    page,
  }) => {
    const tours = new GuidedToursDriver(page);
    await installBillingAppMocks(page, createDashboardBillingModel());
    await page.goto('/customers');
    await tours.area('Manage billing').click();
    await tours.startButton().click();

    const titles = [
      'Welcome to Kaiten',
      'One view per job',
      'What you sell, described once',
      'Each customer, and what they have',
      'Flags that know the contract',
      'Which version runs, for whom, where',
      'The invoice follows the contract',
      'Your code and your agents read the same model',
      'Who changed what, and when',
    ];
    for (const [index, title] of titles.entries()) {
      await tours.expectStep(title, `${index + 1} / 10`);
      await tours.next(title);
    }
    await tours.expectStep('Your turn', '10 / 10');

    await tours.nextTourButton().click();
    await tours.expectStep('Kaiten composes, Stripe collects');
  });
});

test.describe('the tour that creates a customer', () => {
  const orbit = buildCustomer({
    externalCustomerId: null,
    id: 'customer-1',
    name: 'Orbit Labs',
    slug: 'orbit-labs',
  });

  test.beforeEach(async ({ page }) => {
    await installOnboarding(page);
    await startWithWorkAreas(page);
    await installCustomerAppMocks(page, createEmptyCustomersModel());
    // The instances keep a list of customers of their own: it holds the one the tour
    // creates, under the id the customers give to their first one.
    await installInstanceAppMocks(
      page,
      new InstanceAppModel({
        customers: [orbit],
        licenses: [
          buildLicense({
            description: 'The offer of a growing customer',
            id: 'license-growth',
            isDefault: true,
            name: 'Growth',
            slug: 'growth',
            type: 'PAID',
            version: '1',
            versionName: 'Launch',
          }),
        ],
      }),
    );
    await new CustomersListDriver(page).goto();
    await new GuidedToursDriver(page).startFromMenu(
      'Create your first customer',
    );
  });

  /** From the first step to the dialog of the new customer. */
  async function openCustomerDialog(page: Page) {
    const tours = new GuidedToursDriver(page);
    await tours.next('A customer, an instance, a license');
    await tours.expectStep('Your customers');
    // The person clicks what is shown: there is no Next to press.
    await expect(tours.nextButton('Your customers')).toHaveCount(0);
    await navEntry(page, 'Customers').click();
    await tours.expectStep('Add a customer');
    await page.getByRole('link', { name: 'New Customer' }).click();
    await tours.expectStep('Name it, then create it');
    await expect(page).toHaveURL('/customers/new');
  }

  test('follows a person who creates the customer and its instance, to what it can use', async ({
    page,
  }) => {
    const tours = new GuidedToursDriver(page);
    const customer = new CustomerFormDriver(page);
    const instance = new InstanceFormDriver(page);

    await openCustomerDialog(page);
    await customer.fill({ name: 'Orbit Labs' });
    await customer.createButton().click();

    // The page of the new customer opened, and the tour went there by itself.
    await expect(page).toHaveURL('/customers/orbit-labs');
    await tours.expectStep('Give it an instance');
    await new CustomerDetailDriver(page).openCreateInstanceDialog();

    await tours.expectStep('Choose its license');
    await expect(page).toHaveURL('/customers/orbit-labs/instances/new');
    const form = page.getByRole('dialog', { name: 'New Instance' });
    // The form keeps the steps it is past in the page, under the current one.
    const nextOfForm = form
      .getByRole('button', { name: 'Next', exact: true })
      .last();
    await instance.fillDetails({ name: 'Orbit Production' });
    await nextOfForm.click();
    await instance.chooseLicense('Growth v1');
    await nextOfForm.click();
    // The steps of the form are the console's: the tour stayed on its own.
    await tours.expectStep('Choose its license');
    await instance.clickCreate();

    await expect(page).toHaveURL('/customers/instances/orbit-production');
    await tours.expectStep('What this customer can use');
    await page
      .getByRole('main')
      .getByRole('tab', { name: 'Entitlements & Usage' })
      .click();

    await expect(page).toHaveURL(
      '/customers/instances/orbit-production/entitlements',
    );
    await tours.next('An exception, not a new license');

    await tours.expectStep('Your watch list', '9 / 9');
    await expect(page).toHaveURL('/dashboard');
    await expect(tours.nextTourButton()).toHaveText(
      'Next tour: Connect your product',
    );
  });

  test('follows a customer created the moment the step shows, without waiting', async ({
    page,
  }) => {
    const tours = new GuidedToursDriver(page);
    const customer = new CustomerFormDriver(page);
    await openCustomerDialog(page);
    await customer.fill({ name: 'Orbit Labs' });
    await customer.createButton().click();

    await tours.expectFollowedTo('Give it an instance');
    await expect(page).toHaveURL('/customers/orbit-labs');
  });

  test('passes over the pages of a customer the person did not create', async ({
    page,
  }) => {
    const tours = new GuidedToursDriver(page);
    await openCustomerDialog(page);

    // The step stands over a modal dialog of the console, whose field stays usable.
    const name = new CustomerFormDriver(page).nameField();
    await name.fill('Orbit Labs');
    await expect(name).toHaveValue('Orbit Labs');
    await name.clear();
    await tours.next('Name it, then create it');

    // From the fourth step to the ninth: none of the five between stands on a page that is open.
    await tours.expectStep('Your watch list', '9 / 9');
    await expect(page).toHaveURL('/dashboard');
    await tours.finish('Your watch list');
  });

  test('goes back across the pages with Previous', async ({ page }) => {
    const tours = new GuidedToursDriver(page);
    await openCustomerDialog(page);

    await tours.previous('Name it, then create it');
    await tours.expectStep('Add a customer');
    await expect(page).toHaveURL('/customers');

    // And forward again, by the same click.
    await page.getByRole('link', { name: 'New Customer' }).click();
    await tours.expectStep('Name it, then create it');
    await expect(page).toHaveURL('/customers/new');
  });

  test('ends on Escape and leaves the page usable', async ({ page }) => {
    const tours = new GuidedToursDriver(page);
    await tours.expectStep('A customer, an instance, a license');
    await page.keyboard.press('Escape');

    await tours.expectNoStep();
    await page.getByRole('link', { name: 'New Customer' }).click();
    await expect(page).toHaveURL('/customers/new');
    await expect(new CustomerFormDriver(page).nameField()).toBeEditable();
  });
});

test('the tour of the offer follows a person who creates an entitlement and the license that grants it', async ({
  page,
}) => {
  const tours = new GuidedToursDriver(page);
  const entitlement = new EntitlementFormDriver(page);
  await installOnboarding(page);
  await startWithWorkAreas(page);
  await installCustomerAppMocks(page, createEmptyCustomersModel());
  await installEntitlementAppMocks(page, createEmptyEntitlementsModel());
  // The licenses look a grant up in a catalogue of their own: it holds the entitlement the
  // tour creates.
  await installLicenseAppMocks(
    page,
    new LicenseAppModel({
      entitlements: [
        buildEntitlement({ name: 'Storage Reads', slug: 'storage-reads' }),
      ],
    }),
  );
  await new CustomersListDriver(page).goto();
  await tours.startFromMenu('Build your offer');

  await tours.next('What you sell, in two objects');
  await tours.expectStep('Entitlements first');
  await expect(page).toHaveURL('/catalog/entitlements');
  await page.locator('a[href="/catalog/entitlements/new"]').first().click();

  await tours.expectStep('Choose its type');
  await entitlement.fill({ name: 'Storage Reads' });
  await entitlement.clickNext();
  // The second half of the form is the same step of the tour.
  await tours.expectStep('Choose its type');
  await entitlement.submitButton().click();

  await tours.expectStep('Then a license');
  await expect(page).toHaveURL('/catalog/licenses');
  await page.locator('a[href="/catalog/licenses/new"]').first().click();

  await tours.expectStep('Grant the entitlement, with its limit');
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Growth');
  await page.getByRole('textbox', { name: 'Version Name' }).fill('Launch');
  const grants = new LicenseDetailDriver(page);
  await grants.addNumericGrant('Storage Reads', '500');
  await expect(grants.grantRow('Storage Reads')).toBeVisible();
  // The dialog of the grant is a stop inside the form: the tour waited.
  await tours.expectStep('Grant the entitlement, with its limit');
  await page.getByRole('button', { name: 'Create License' }).click();

  await tours.expectStep('The whole offer on one screen');
  await expect(page).toHaveURL('/catalog/licenses');
  await expect(
    page.getByRole('main').getByText('Growth', { exact: true }).first(),
  ).toBeVisible();
  await tours.next('The whole offer on one screen');

  await tours.expectStep('Your offer exists', '7 / 7');
  await expect(tours.nextTourButton()).toHaveText(
    'Next tour: Create your first customer',
  );
});

test('the tour of the offer follows an entitlement created the moment the step shows, without waiting', async ({
  page,
}) => {
  const tours = new GuidedToursDriver(page);
  const entitlement = new EntitlementFormDriver(page);
  await installOnboarding(page);
  await startWithWorkAreas(page);
  await installEntitlementAppMocks(page, createEmptyEntitlementsModel());
  await installLicenseAppMocks(page, new LicenseAppModel());
  await page.goto('/catalog/entitlements');
  await tours.startFromMenu('Build your offer');
  await tours.next('What you sell, in two objects');
  await tours.expectStep('Entitlements first');
  await page.locator('a[href="/catalog/entitlements/new"]').first().click();

  await tours.expectStep('Choose its type');
  await entitlement.fill({ name: 'Storage Reads' });
  await entitlement.clickNext();
  await entitlement.submitButton().click();

  await tours.expectFollowedTo('Then a license');
  await expect(page).toHaveURL('/catalog/licenses');
});

test('the tour of the integration follows a person to the value of their first token', async ({
  page,
}) => {
  const tours = new GuidedToursDriver(page);
  const accounts = new ServiceAccountsDriver(page);
  await installOnboarding(page);
  await startWithWorkAreas(page);
  await installCustomerAppMocks(page, createEmptyCustomersModel());
  await installServiceAccountAppMocks(page, new ServiceAccountAppModel());
  await answerTokenCreation(page, {
    createdAt: '2026-10-02T10:05:00Z',
    createdBy: { id: 'user-e2e', name: 'E2E Tester' },
    id: 'token-1',
    name: '',
    scopes: [],
    token: 'ksh_e2e_shown_once',
  });
  await new CustomersListDriver(page).goto();
  await tours.startFromMenu('Connect your product');

  await tours.next('Your product asks Kaiten');
  await tours.expectStep('One service account per application');
  await expect(page).toHaveURL('/integrations/service-accounts');
  await accounts.openCreateDialog();

  await tours.expectStep('Name it');
  const form = page.getByRole('dialog', { name: 'Create Service Account' });
  await form.getByLabel('Name', { exact: true }).fill('Checkout API');
  await form.getByRole('button', { name: 'Create', exact: true }).click();

  await tours.expectStep('Generate a token');
  await expect(page).toHaveURL('/integrations/service-accounts');
  await accounts.expectAccountVisible('Checkout API');
  await page.getByRole('button', { name: 'Generate Token' }).click();

  await tours.expectStep('Data plane is enough to start');
  await expect(page).toHaveURL(
    '/integrations/service-accounts/checkout-api/tokens/new',
  );
  await page.getByRole('main').getByLabel('Name', { exact: true }).fill('Prod');
  await page.getByRole('button', { name: /^Data plane/ }).click();
  await page.getByRole('button', { name: 'Create Token' }).click();

  // The same page now shows the value, and the tour moved on by itself.
  await tours.expectStep('Copy it now');
  await expect(page.getByRole('textbox', { name: 'Prod' })).toHaveValue(
    'ksh_e2e_shown_once',
  );
  await tours.next('Copy it now');

  // The suite serves a deployment that does not host the MCP server: its step is passed over.
  await tours.expectStep('Over to your code', '8 / 8');
  await expect(tours.step('And for your AI assistants')).toHaveCount(0);
  const quickstart = tours
    .step('Over to your code')
    .getByRole('link', { name: 'quickstart' });
  await expect(quickstart).toHaveAttribute(
    'href',
    'https://docs.kaiten.sh/docs/get-started/quickstart/',
  );
  await expect(quickstart).toHaveAttribute('target', '_blank');
  await expect(tours.nextTourButton()).toHaveText(
    'Next tour: A flag that follows the license',
  );
});

test.describe('the tour of the feature flags', () => {
  test.beforeEach(async ({ page }) => {
    await installOnboarding(page);
    await startWithWorkAreas(page);
    await installFeatureFlagAppMocks(page, createEmptyFeatureFlagsModel());
    await new FeatureFlagsListDriver(page).goto();
    await new GuidedToursDriver(page).startFromMenu(
      'A flag that follows the license',
    );
  });

  /** From the first step to the form of the new flag. */
  async function openFlagForm(page: Page) {
    const tours = new GuidedToursDriver(page);
    await tours.next('Release without deploying');
    await tours.expectStep('Your feature flags');
    await navEntry(page, 'Feature Flags').click();
    await tours.expectStep('Create a flag');
    await page.locator('a[href="/feature-flags/new"]').first().click();
    await tours.next('Four steps');
    await tours.expectStep('Describe it');
    await expect(page).toHaveURL('/feature-flags/new');
  }

  /** The Next of the form: the one of the tour has the same name. */
  const nextOfForm = (page: Page) =>
    page.getByRole('main').getByRole('button', { name: 'Next', exact: true });

  /** Fills the form up to its last step, whose button creates the flag. */
  async function fillFlag(page: Page) {
    const form = new FeatureFlagFormDriver(page);
    await form.fillGeneralStep({ name: 'New Search' });
    await nextOfForm(page).click();
    await nextOfForm(page).click();
    await form.chooseDefaultVariantStep('true');
    await nextOfForm(page).click();
    await expect(form.createButton()).toBeVisible();
  }

  test('goes to its end without a flag, back on the list', async ({ page }) => {
    const tours = new GuidedToursDriver(page);
    await openFlagForm(page);
    await tours.next('Describe it');
    await tours.next('The rule reads the license');

    await tours.expectStep('It follows the contract', '7 / 7');
    await expect(page).toHaveURL('/feature-flags');
    await expect(tours.nextTourButton()).toHaveCount(0);
    await tours.finish('It follows the contract');
  });

  test('ends on the list with the flag created from the step that describes it, and opens no empty form', async ({
    page,
  }) => {
    const tours = new GuidedToursDriver(page);
    await openFlagForm(page);
    await fillFlag(page);
    // The steps of the form are the console's: the tour stayed on its own.
    await tours.expectStep('Describe it');
    await new FeatureFlagFormDriver(page).createButton().click();

    // The step about the rule stands on the form the person sent: it is passed over.
    await tours.expectStep('It follows the contract', '7 / 7');
    await expect(page).toHaveURL('/feature-flags');
    await new FeatureFlagsListDriver(page).expectFlagVisibleInTable(
      'New Search',
    );
  });

  test('follows a flag created the moment the step shows, without waiting or opening the form again', async ({
    page,
  }) => {
    const tours = new GuidedToursDriver(page);
    const create = new FeatureFlagFormDriver(page).createButton();
    await openFlagForm(page);
    await fillFlag(page);
    // Back and forth over the filled form: all that is left to do on the step is to send it.
    await tours.previous('Describe it');
    await tours.next('Four steps');
    await tours.expectStep('Describe it');
    const opened: string[] = [];
    page.on('framenavigated', (frame) =>
      opened.push(new URL(frame.url()).pathname),
    );
    await create.click();

    await tours.expectFollowedTo('It follows the contract');
    await expect(page).toHaveURL('/feature-flags');
    expect(opened).toContain('/feature-flags');
    expect(opened).not.toContain('/feature-flags/new');
  });

  test('ends on the list with the flag created from the step about its rule', async ({
    page,
  }) => {
    const tours = new GuidedToursDriver(page);
    await openFlagForm(page);
    await tours.next('Describe it');
    await tours.expectStep('The rule reads the license');
    await fillFlag(page);
    await new FeatureFlagFormDriver(page).createButton().click();

    await tours.expectStep('It follows the contract', '7 / 7');
    await expect(page).toHaveURL('/feature-flags');
    await new FeatureFlagsListDriver(page).expectFlagVisibleInTable(
      'New Search',
    );
  });
});

test('the tour of the releases shows the components, the releases and the zones, and creates nothing', async ({
  page,
}) => {
  const tours = new GuidedToursDriver(page);
  await installOnboarding(page);
  await startWithWorkAreas(page);
  await installCustomerAppMocks(page, createEmptyCustomersModel());
  await installReleaseManagementAppMocks(
    page,
    createReleaseManagementReadModel(),
  );
  await new CustomersListDriver(page).goto();
  await tours.startFromMenu('Follow a release to its zones');

  await tours.next('Which version runs for which customer');
  await tours.expectStep('Your releases');
  await navEntry(page, 'Releases').click();
  await tours.expectStep('Components first');
  await expect(page).toHaveURL('/releases');
  await page.locator('main a[href="/releases/components"]').click();
  await tours.expectStep('A component, a version');
  await expect(page).toHaveURL('/releases/components');
  await tours.next('A component, a version');
  await tours.expectStep('Then the release');
  await expect(page).toHaveURL('/releases');
  await tours.next('Then the release');
  await tours.expectStep('Where your customers run');
  await page.locator('main a[href="/releases/deployment-zones"]').click();
  await expect(page).toHaveURL('/releases/deployment-zones');
  await tours.next('One zone per environment');

  await tours.expectStep('Deploying is recording', '8 / 8');
  await tours.finish('Deploying is recording');
});

test('the tour of billing goes from the connector to the billing tab of the dashboard', async ({
  page,
}) => {
  const tours = new GuidedToursDriver(page);
  const { billing, connectors } = createStripeConnectorModels();
  await installOnboarding(page);
  await startWithWorkAreas(page, ['billing']);
  await installCustomerAppMocks(page, createEmptyCustomersModel());
  await installBillingAppMocks(page, billing);
  await installConnectorAppMocks(page, connectors);
  await installInstanceAppMocks(page, createEmptyInstancesModel());
  await new CustomersListDriver(page).goto();
  await tours.startFromMenu('From the license to the invoice');

  await tours.next('Kaiten composes, Stripe collects');
  await tours.expectStep('Connect Stripe');
  await expect(page).toHaveURL('/integrations/connectors');
  await tours.next('Connect Stripe');
  await tours.expectStep('A price sits on a license version');
  await expect(page).toHaveURL('/catalog/licenses');
  await tours.next('A price sits on a license version');
  await tours.expectStep('A subscription sits on an instance');
  await expect(page).toHaveURL('/customers/instances');
  await tours.next('A subscription sits on an instance');
  await tours.next('Your invoices');

  await tours.expectStep('Your tab', '6 / 6');
  await expect(page).toHaveURL('/dashboard?view=billing');
  await tours.finish('Your tab');
});

test.describe('the menu of the tours', () => {
  const customersTour = 'Create your first customer';
  const offerTour = 'Build your offer';

  test.beforeEach(async ({ page }) => {
    await installOnboarding(page);
    await startWithWorkAreas(page);
    await installCustomerAppMocks(page, createEmptyCustomersModel());
  });

  test('lists the map of the console and the tours by area, without billing where it is off', async ({
    page,
  }) => {
    const tours = new GuidedToursDriver(page);
    await new CustomersListDriver(page).goto();
    await tours.openMenu();

    await expect(page.getByRole('menuitem')).toHaveText([
      WELCOME_TOUR,
      'Connect your product',
      'Follow a release to its zones',
      offerTour,
      'A flag that follows the license',
      customersTour,
      'Change my answer',
    ]);
    await expect(page.getByRole('menu').getByRole('group')).toHaveCount(3);
    await expect(tours.menuArea('Billing')).toHaveCount(0);
  });

  test('lists the tour of billing where it is on', async ({ page }) => {
    const tours = new GuidedToursDriver(page);
    await installBillingAppMocks(page, createDashboardBillingModel());
    await new CustomersListDriver(page).goto();
    await tours.openMenu();

    await expect(
      tours
        .menuArea('Billing')
        .getByRole('menuitem', { name: 'From the license to the invoice' }),
    ).toBeVisible();
  });

  test('leaves out the tours that create what the session may not', async ({
    page,
  }) => {
    const tours = new GuidedToursDriver(page);
    await signInWithScopes(page, SESSION_SCOPES.reader);
    await page.goto('/customers');
    await tours.openMenu();

    await expect(tours.menuItem(WELCOME_TOUR)).toBeVisible();
    await expect(tours.menuItem(customersTour)).toHaveCount(0);
    await expect(tours.menuItem(offerTour)).toHaveCount(0);
    // The area of the customers has no other tour: it is not listed either.
    await expect(tours.menuArea('Customers')).toHaveCount(0);
  });
});
