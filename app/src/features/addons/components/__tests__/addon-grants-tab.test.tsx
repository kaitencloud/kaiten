import { QueryClientProvider } from '@tanstack/react-query';
import { useRouterState } from '@tanstack/react-router';
import { act, screen, waitFor, within } from '@testing-library/react';
import { Suspense } from 'react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { AddonEntitlement, NewAddonGrant } from '@/api-client';
import {
  handleAssignAddonEntitlement,
  handleGetAddon,
  handleGetAddonEntitlement,
  handleGetBillingCapabilities,
  handleGetLicenseEntitlements,
  handleListAddonCompatibility,
  handleListAddonEntitlements,
  handleListEntitlements,
  handleListLicenseFamilies,
  handleUnassignAddonEntitlement,
  handleUpdateAddonEntitlement,
} from '@/api-client/msw.gen';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  createLoadedPageClient,
  pageOf,
  refusal,
  sessionToken,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { buildGrant } from '../../../../../e2e/app/_support/fixtures/build-pricing';
import { buildLicense } from '../../../../../e2e/app/_support/fixtures/build-license';
import { billingCapabilitiesProfiles } from '../../../../../e2e/app/_support/model/billing-capabilities';
import { addonCompatibilityQueryOptions, addonLicenseFamiliesQueryOptions } from '@/domains/billing';
import { addonGrantsQueryOptions, addonQueryOptions, entitlementsQueryOptions } from '../../queries';
import { AddonGrantsTab } from '../grants';
import {
  API_CALLS,
  ENTITLEMENTS,
  licenseFamily,
  SEATS_DRAFT,
  seatsGrant,
} from './addon-test-support';

const getAuthToken = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
// The router is the real one of the provider the tab is mounted in: the dialog leaves through its history.
vi.mock('@tanstack/react-router', async () =>
  (await import('./addon-test-support')).createAddonRouterModule(vi.fn(), true),
);

useBillingTexts();

const SCOPES = ['read:billing', 'read:addons', 'write:addons', 'read:licenses'];

beforeEach(() => {
  getAuthToken.mockResolvedValue(sessionToken(SCOPES));
  server.use(
    handleGetBillingCapabilities({ body: billingCapabilitiesProfiles.stackWithAddons() }),
    handleGetAddon({ body: SEATS_DRAFT }),
    handleListAddonEntitlements({ body: [seatsGrant()] }),
    handleListEntitlements({ body: pageOf(ENTITLEMENTS) }),
    handleListAddonCompatibility({ body: { familySlugs: [] } }),
    handleListLicenseFamilies({ body: pageOf([]) }),
  );
});

// The client of the tab on screen, and how many times the grants of a license were read.
let tabClient: ReturnType<typeof createLoadedPageClient>;
let licenseReads = 0;

beforeEach(() => {
  licenseReads = 0;
});

/**
 * Resolves once the grants of the license have been read and shown: a warning that is going to
 * appear has appeared by then, so that a test that expects none can look.
 */
async function licenseGrantsShown() {
  await waitFor(() => expect(licenseReads).toBeGreaterThan(0));
  await waitFor(() => expect(tabClient.isFetching()).toBe(0));
  await act(async () => {});
}

const OVERVIEW = `/catalog/addons/${SEATS_DRAFT.slug}`;
const TAB = `${OVERVIEW}/entitlements`;
// The route of the tab, as the route tree writes it: the dialog leaves for it.
const TAB_ROUTE = '/catalog/addons/$addonSlug/entitlements';

/** What the browser holds when a link of the tab opened the dialog: the tab, then the dialog over it. */
const openedFromTheTab = (grantParam?: string) =>
  grantParam === undefined ? [TAB] : [TAB, `${TAB}?grant=${grantParam}`];

/**
 * The tab as its route draws it: the grant it opens is the one the address holds, as the route's
 * search holds it, which follows the page the router has loaded and not the one it is going to.
 */
function TabAtItsAddress() {
  const grant = useRouterState({
    select: (state) => (state.resolvedLocation?.search as { grant?: string } | undefined)?.grant,
  });

  return <AddonGrantsTab addonSlug={SEATS_DRAFT.slug} grantParam={grant} />;
}

type Routes = NonNullable<Parameters<typeof renderWithRouteHistory>[1]['routes']>;

/** The tab in the console's providers, on a history that is the test's to read: the dialog its address names leaves through it. */
async function renderTab(
  grantParam?: string,
  entries = openedFromTheTab(grantParam),
  routes: Routes = [TAB_ROUTE],
) {
  // What the route loads before the tab is drawn, as it loads it: the tab never suspends, so no
  // fallback is shown and then replaced, which React holds back for 300 ms.
  const client = createLoadedPageClient();
  tabClient = client;
  await Promise.all([
    client.ensureQueryData(addonQueryOptions(SEATS_DRAFT.slug)),
    client.ensureQueryData(addonGrantsQueryOptions(SEATS_DRAFT.slug)),
    client.ensureQueryData(entitlementsQueryOptions),
    client.prefetchQuery(addonCompatibilityQueryOptions(SEATS_DRAFT.slug)),
    client.prefetchQuery(addonLicenseFamiliesQueryOptions()),
  ]);

  return renderWithRouteHistory(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <Suspense fallback={null}>
          <TabAtItsAddress />
        </Suspense>
      </TooltipProvider>
    </QueryClientProvider>,
    { entries, routes },
  );
}

/** Records what the API is asked to give the version. */
function serveAssign(answer?: (body: NewAddonGrant) => Response) {
  const bodies: NewAddonGrant[] = [];
  server.use(
    handleAssignAddonEntitlement(async ({ request }) => {
      const body = (await request.json()) as NewAddonGrant;
      bodies.push(body);

      return (
        answer?.(body) ??
        HttpResponse.json(
          { ...seatsGrant(), entitlementSlug: body.entitlementSlug } as AddonEntitlement,
          { status: 201 },
        )
      );
    }),
  );

  return bodies;
}

const choose = async (name: string) => {
  await userEvent.click(await screen.findByRole('combobox', { name: /Entitlement/ }));
  await userEvent.click(await screen.findByRole('option', { name }));
};

describe('the grants of a version', () => {
  it('say what one unit gives, how it combines with the license, and the overage it allows', async () => {
    await renderTab();

    const row = (await screen.findByText('Seats')).closest('tr');

    expect(within(row!).getByText('5 per unit')).toBeInTheDocument();
    expect(within(row!).getByText('Add')).toBeInTheDocument();
    // No percentage of its own: it inherits the license's.
    expect(within(row!).getByText('Inherit')).toBeInTheDocument();
  });

  it('say a flag is enabled and an overage that is a hard limit, and a soft one by its percentage', async () => {
    server.use(
      handleListAddonEntitlements({
        body: [
          { ...seatsGrant(), limitCapExceededOveragePercent: 0 },
          {
            entitlementSlug: 'advanced-analytics',
            entitlementType: 'BOOLEAN',
            id: 'grant-analytics',
            overrideBehavior: 'MAX',
            value: { type: 'boolean', value: true },
            limitCapExceededOveragePercent: null,
          },
          {
            ...seatsGrant(),
            entitlementSlug: 'api-calls',
            id: 'grant-calls',
            limitCapExceededOveragePercent: 20,
            value: { type: 'number', value: 1000 },
          },
        ],
      }),
    );
    await renderTab();

    expect(await screen.findByText('Enabled')).toBeInTheDocument();
    expect(screen.getByText('Hard limit')).toBeInTheDocument();
    expect(screen.getByText(/20/)).toBeInTheDocument();
  });

  it('offer to add one, while an entitlement is left to grant and the session may write', async () => {
    await renderTab();

    expect(await screen.findByRole('link', { name: 'Add entitlement' })).toHaveAttribute(
      'href',
      '/catalog/addons/extra-seats-v2/entitlements?grant=new',
    );
  });

  it('are only read by a session that may not write them', async () => {
    getAuthToken.mockResolvedValue(sessionToken(['read:billing', 'read:addons']));
    await renderTab();

    await screen.findByText('Seats');

    expect(screen.queryByRole('link', { name: 'Add entitlement' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Edit/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
  });

  it('are not added to once every entitlement is granted', async () => {
    server.use(
      handleListEntitlements({ body: pageOf([ENTITLEMENTS[0]!]) }),
    );
    await renderTab();

    await screen.findByText('Seats');

    expect(screen.queryByRole('link', { name: 'Add entitlement' })).toBeNull();
  });
});

describe('giving a version a grant', () => {
  it("sends a number that adds to the license's, with no overage so that it inherits the license's", async () => {
    const bodies = serveAssign();
    const route = await renderTab('new');
    await choose('API Calls');

    await userEvent.type(await screen.findByLabelText(/Value per unit/), '1000');
    await userEvent.click(screen.getByRole('combobox', { name: /Combines with the license/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'Add' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Add entitlement' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      entitlementSlug: 'api-calls',
      overrideBehavior: 'ADD',
      value: { type: 'number', value: 1000 },
    });
    // The contract declares an integer and not a null: left empty, the member is not there.
    expect(bodies[0]).not.toHaveProperty('limitCapExceededOveragePercent');
    // The dialog is left by going back to the tab it was opened from.
    await waitFor(() => expect(route.at()).toBe(TAB));
    expect(route.navigations).toEqual([{ action: 'BACK', to: TAB }]);
  });

  it("sends the overage that was typed, which replaces the license's", async () => {
    const bodies = serveAssign();
    await renderTab('new');
    await choose('API Calls');

    await userEvent.type(await screen.findByLabelText(/Value per unit/), '1000');
    await userEvent.type(screen.getByLabelText(/Overage allowance/), '20');
    await userEvent.click(await screen.findByRole('button', { name: 'Add entitlement' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      limitCapExceededOveragePercent: 20,
      overrideBehavior: 'MAX',
    });
  });

  it("sends a flag as enabled, with none of the members of a number", async () => {
    const bodies = serveAssign();
    await renderTab('new');
    await choose('Advanced Analytics');

    await userEvent.click(await screen.findByRole('button', { name: 'Add entitlement' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      entitlementSlug: 'advanced-analytics',
      value: { type: 'boolean', value: true },
    });
  });

  it('says what is missing when a new grant is sent empty, and nothing is sent', async () => {
    const bodies = serveAssign();
    await renderTab('new');
    const submit = await screen.findByRole('button', { name: 'Add entitlement' });

    await userEvent.click(submit);

    const entitlement = screen.getByRole('combobox', { name: /Entitlement/ });
    await waitFor(() => expect(entitlement).toHaveFocus());
    expect(entitlement).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Pick an entitlement.')).toBeInTheDocument();
    expect(screen.getByText('Enter a whole number, 0 or more, or choose unlimited.')).toBeInTheDocument();
    expect(bodies).toEqual([]);

    await choose('API Calls');
    await userEvent.click(submit);

    const value = screen.getByLabelText(/Value per unit/);
    await waitFor(() => expect(value).toHaveFocus());
    expect(value).toHaveAttribute('aria-invalid', 'true');
    expect(bodies).toEqual([]);

    await userEvent.click(submit);
    await waitFor(() => expect(value).toHaveFocus());
    expect(bodies).toEqual([]);
  });

  it('asks for a value before it asks the API, and says what is wrong with it', async () => {
    const bodies = serveAssign();
    await renderTab('new');
    await choose('API Calls');
    const value = await screen.findByLabelText(/Value per unit/);

    await userEvent.type(value, '1.5');
    await userEvent.tab();

    expect(await screen.findByText('Enter a whole number, 0 or more, or choose unlimited.')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Add entitlement' }));
    expect(bodies).toEqual([]);
  });

  it('shows the refusal of a value on its field, with the words of the API', async () => {
    const bodies = serveAssign(() =>
      refusal(422, {
        code: 'AssignAddonEntitlement.InvalidValue',
        detail: 'value.type must be "number" for NUMBER entitlements',
      }),
    );
    const route = await renderTab('new');
    await choose('API Calls');
    await userEvent.type(await screen.findByLabelText(/Value per unit/), '1000');

    await userEvent.click(await screen.findByRole('button', { name: 'Add entitlement' }));

    expect(await screen.findByText('value.type must be "number" for NUMBER entitlements')).toBeInTheDocument();
    expect(route.navigations).toEqual([]);

    // The button stays clickable: pressing it again sends nothing and goes to the value.
    const value = screen.getByLabelText(/Value per unit/);
    await userEvent.click(screen.getByRole('button', { name: 'Add entitlement' }));
    await waitFor(() => expect(value).toHaveFocus());
    expect(bodies).toHaveLength(1);
  });

  it.each([
    ['one press', 1],
    ['two presses made in the same task', 2],
  ])('offers Retry on a refusal that changed nothing, and sends the grant once more on %s', async (_, presses) => {
    let calls = 0;
    const bodies = serveAssign(() =>
      ++calls === 1
        ? refusal(503, { detail: 'the service is unavailable' })
        : HttpResponse.json(seatsGrant(), { status: 201 }),
    );
    const route = await renderTab('new');
    await choose('API Calls');
    await userEvent.type(await screen.findByLabelText(/Value per unit/), '1000');
    await userEvent.click(await screen.findByRole('button', { name: 'Add entitlement' }));

    const alert = await screen.findByRole('alert');
    const retry = within(alert).getByRole('button', { name: 'Retry' });
    act(() => {
      for (let press = 0; press < presses; press += 1) retry.click();
    });

    // The dialog ends as on a success: it goes back to the tab it was opened from.
    await waitFor(() => expect(route.at()).toBe(TAB));
    await waitFor(() => expect(tabClient.isMutating()).toBe(0));
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual(bodies[0]);
  });

  it('leads to a new version when an instance with a live subscription holds this one', async () => {
    serveAssign(() =>
      refusal(409, {
        code: 'AssignAddonEntitlement.BillingActive',
        detail: 'an instance with a live subscription holds this add-on version',
      }),
    );
    await renderTab('new');
    await choose('API Calls');
    await userEvent.type(await screen.findByLabelText(/Value per unit/), '1000');

    await userEvent.click(await screen.findByRole('button', { name: 'Add entitlement' }));

    const frozen = await screen.findByRole('alertdialog');
    expect(within(frozen).getByRole('link', { name: 'Create a new version' })).toHaveAttribute(
      'href',
      '/catalog/addons/new?family=extra-seats',
    );
    expect(within(frozen).getByRole('note')).toHaveTextContent(
      'an instance with a live subscription holds this add-on version',
    );
  });
});

describe("the overage a grant allows, against the license's", () => {
  // The default version of the compatible family grants the calls with a 50% overage.
  const serveLicense = (percent: number) => {
    const pro = buildLicense({
      description: 'Pro',
      id: 'license-pro-v2',
      name: 'Pro',
      slug: 'pro-v2',
      type: 'PAID',
    });
    server.use(
      handleListAddonCompatibility({ body: { familySlugs: ['pro'] } }),
      handleListLicenseFamilies({ body: pageOf([licenseFamily('pro', pro)]) }),
      handleGetLicenseEntitlements(() => {
        licenseReads += 1;
        return HttpResponse.json(
          pageOf([
            buildGrant({
              entitlement: API_CALLS,
              license: pro,
              overagePercent: percent,
              value: 100_000,
            }),
          ]),
        );
      }),
    );
  };

  it("is warned about when the own overage of the add-on is lower, and about nothing else", async () => {
    serveLicense(50);
    await renderTab('new');
    await choose('API Calls');
    await userEvent.type(await screen.findByLabelText(/Value per unit/), '1000');
    const overage = screen.getByLabelText(/Overage allowance/);

    await userEvent.type(overage, '20');
    expect(await screen.findByTestId('license-overage-warning')).toHaveTextContent('50');
    expect(screen.getByTestId('license-overage-warning')).toHaveTextContent('20');
    expect(screen.getByTestId('license-overage-warning')).toHaveTextContent('Pro');

    await userEvent.clear(overage);
    await userEvent.type(overage, '80');
    await waitFor(() => expect(screen.queryByTestId('license-overage-warning')).toBeNull());

    // Left empty, it inherits: nothing is lowered.
    await userEvent.clear(overage);
    await waitFor(() => expect(screen.queryByTestId('license-overage-warning')).toBeNull());
  });

  it('is not warned about when the session may not read licenses', async () => {
    getAuthToken.mockResolvedValue(sessionToken(['read:billing', 'read:addons', 'write:addons']));
    serveLicense(50);
    await renderTab('new');
    await choose('API Calls');
    await userEvent.type(await screen.findByLabelText(/Value per unit/), '1000');

    await userEvent.type(screen.getByLabelText(/Overage allowance/), '20');

    // The grants of the license are never asked for, so there is nothing to compare with.
    expect(licenseReads).toBe(0);
    expect(screen.queryByTestId('license-overage-warning')).toBeNull();
    expect(screen.queryByTestId('license-value-warning')).toBeNull();
  });

  it('is not warned about for a grant of 0, which the API ignores with its allowance', async () => {
    serveLicense(50);
    await renderTab('new');
    await choose('API Calls');
    await userEvent.type(await screen.findByLabelText(/Value per unit/), '1000');
    await userEvent.type(screen.getByLabelText(/Overage allowance/), '20');
    expect(await screen.findByTestId('license-overage-warning')).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText(/Value per unit/));
    await userEvent.type(screen.getByLabelText(/Value per unit/), '0');

    await waitFor(() => expect(screen.queryByTestId('license-overage-warning')).toBeNull());
  });
});

describe("the value a grant sets, against the license's", () => {
  // The default version of the compatible family grants 100,000 calls.
  beforeEach(() => {
    const pro = buildLicense({ description: 'Pro', id: 'license-pro-v2', name: 'Pro', slug: 'pro-v2', type: 'PAID' });
    server.use(
      handleListAddonCompatibility({ body: { familySlugs: ['pro'] } }),
      handleListLicenseFamilies({ body: pageOf([licenseFamily('pro', pro)]) }),
      handleGetLicenseEntitlements(() => {
        licenseReads += 1;
        return HttpResponse.json(
          pageOf([buildGrant({ entitlement: API_CALLS, license: pro, overagePercent: 50, value: 100_000 })]),
        );
      }),
    );
  });

  const chooseBehavior = async (name: string) => {
    await userEvent.click(screen.getByRole('combobox', { name: /Combines with the license/ }));
    await userEvent.click(await screen.findByRole('option', { name }));
  };

  it('is warned about when an override is lower, and about nothing else', async () => {
    await renderTab('new');
    await choose('API Calls');
    const value = await screen.findByLabelText(/Value per unit/);
    await userEvent.type(value, '2000');

    // Combined by MAX, as it starts: the larger of the two stays.
    await licenseGrantsShown();
    expect(screen.queryByTestId('license-value-warning')).toBeNull();

    await chooseBehavior('Override');
    const warning = await screen.findByTestId('license-value-warning');
    expect(warning).toHaveTextContent('2,000');
    expect(warning).toHaveTextContent('100,000');
    expect(warning).toHaveTextContent('Pro');

    await userEvent.clear(value);
    await userEvent.type(value, '150000');
    await waitFor(() => expect(screen.queryByTestId('license-value-warning')).toBeNull());

    await userEvent.clear(value);
    await userEvent.type(value, '500');
    expect(await screen.findByTestId('license-value-warning')).toBeInTheDocument();
    await chooseBehavior('Add');
    await waitFor(() => expect(screen.queryByTestId('license-value-warning')).toBeNull());
  });

  it('is not warned about for an unlimited override or one of 0', async () => {
    await renderTab('new');
    await choose('API Calls');
    await chooseBehavior('Override');
    await userEvent.type(await screen.findByLabelText(/Value per unit/), '0');
    await licenseGrantsShown();
    expect(screen.queryByTestId('license-value-warning')).toBeNull();

    await userEvent.click(screen.getByRole('checkbox', { name: 'Unlimited' }));
    expect(screen.queryByTestId('license-value-warning')).toBeNull();
  });
});

describe('editing and removing a grant', () => {
  it('opens a grant on its values, and replaces it with what was changed', async () => {
    const bodies: unknown[] = [];
    server.use(
      // The grant as the API holds it: the update reads it again before it writes.
      handleGetAddonEntitlement(() => HttpResponse.json(seatsGrant())),
      handleUpdateAddonEntitlement(async ({ request }) => {
        bodies.push(await request.json());

        return HttpResponse.json(seatsGrant());
      }),
    );
    await renderTab('seats');

    const value = await screen.findByLabelText(/Value per unit/);
    expect(value).toHaveValue('5');
    // A grant opened and left as it is has nothing to save.
    expect(screen.getByRole('button', { name: 'Save entitlement' })).toHaveAttribute('aria-disabled', 'true');
    await userEvent.clear(value);
    await userEvent.type(value, '8');
    await userEvent.click(await screen.findByRole('button', { name: 'Save entitlement' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      overrideBehavior: 'ADD',
      value: { type: 'number', value: 8 },
    });
  });

  it('keeps how the grant combines when another tab changed it, and sends the value that was typed', async () => {
    const bodies: unknown[] = [];
    server.use(
      handleGetAddonEntitlement(() =>
        HttpResponse.json({ ...seatsGrant(), overrideBehavior: 'MAX' }),
      ),
      handleUpdateAddonEntitlement(async ({ request }) => {
        bodies.push(await request.json());

        return HttpResponse.json(seatsGrant());
      }),
    );
    await renderTab('seats');

    const value = await screen.findByLabelText(/Value per unit/);
    await userEvent.clear(value);
    await userEvent.type(value, '8');
    await userEvent.click(await screen.findByRole('button', { name: 'Save entitlement' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      overrideBehavior: 'MAX',
      value: { type: 'number', value: 8 },
    });
  });

  it('says the grant is gone when it was removed meanwhile, and writes nothing', async () => {
    const bodies: unknown[] = [];
    server.use(
      handleGetAddonEntitlement(() =>
        refusal(404, { code: 'GetAddonEntitlement.NotFound', detail: 'The grant does not exist' }),
      ),
      handleUpdateAddonEntitlement(async ({ request }) => {
        bodies.push(await request.json());

        return HttpResponse.json(seatsGrant());
      }),
    );
    await renderTab('seats');

    const value = await screen.findByLabelText(/Value per unit/);
    await userEvent.clear(value);
    await userEvent.type(value, '8');
    await userEvent.click(await screen.findByRole('button', { name: 'Save entitlement' }));

    expect(await screen.findByText('The grant does not exist')).toBeInTheDocument();
    expect(bodies).toHaveLength(0);
  });

  it('leaves a link to a grant the version does not have, and one to a dialog that cannot open, by taking the place of its entry', async () => {
    await renderTab('ghost');

    const left = await screen.findByTestId('left');
    expect(left).toHaveAttribute('data-to', '/catalog/addons/$addonSlug/entitlements');
    expect(left).toHaveAttribute('data-replace', 'true');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks before it takes a grant away, and removes it once confirmed', async () => {
    const removed = vi.fn();
    server.use(
      handleUnassignAddonEntitlement(({ params }) => {
        removed(params.entitlementSlug);

        return new HttpResponse(null, { status: 204 });
      }),
    );
    await renderTab();

    await userEvent.click(await screen.findByRole('button', { name: 'Remove Seats' }));
    const confirmation = await screen.findByRole('alertdialog');
    expect(removed).not.toHaveBeenCalled();
    await userEvent.click(within(confirmation).getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(removed).toHaveBeenCalledWith('seats'));
  });

  it('shows any other refusal of a removal in the dialog, which stays open, and gives it the focus', async () => {
    server.use(
      handleUnassignAddonEntitlement(() =>
        refusal(409, {
          code: 'UnassignAddonEntitlement.MeteredByPrice',
          detail: 'a price of this version measures the entitlement',
        }),
      ),
    );
    await renderTab();

    await userEvent.click(await screen.findByRole('button', { name: 'Remove Seats' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('a price of this version measures the entitlement');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    await waitFor(() => expect(alert).toHaveFocus());
  });

  it('leads to a new version when the version cannot be changed, and says why', async () => {
    server.use(
      handleUnassignAddonEntitlement(() =>
        refusal(409, {
          code: 'UnassignAddonEntitlement.BillingActive',
          detail: 'a live subscription holds this add-on version',
        }),
      ),
    );
    await renderTab();

    await userEvent.click(await screen.findByRole('button', { name: 'Remove Seats' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(screen.getAllByRole('alertdialog').some((candidate) => within(candidate).queryByRole('link', { name: 'Create a new version' }))).toBe(true));
  });
});

describe('leaving the dialog of a grant', () => {
  const cancel = async () =>
    userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  const dialogGone = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  it.each(['Cancel', 'Escape'])('goes back to the tab it was opened from with %s', async (way) => {
    const route = await renderTab('new');
    await screen.findByRole('dialog');

    if (way === 'Escape') {
      await userEvent.keyboard('{Escape}');
    } else {
      await cancel();
    }

    await dialogGone();
    expect(route.at()).toBe(TAB);
    expect(route.navigations).toEqual([{ action: 'BACK', to: TAB }]);
    // The dialog's entry is still above, as after a back.
    expect(route.entries()).toEqual([TAB, `${TAB}?grant=new`]);
  });

  it('goes back to the tab when it was opened from a page that is not the tab', async () => {
    const route = await renderTab('new', [OVERVIEW, `${TAB}?grant=new`]);

    await cancel();

    await dialogGone();
    expect(route.at()).toBe(OVERVIEW);
    expect(route.navigations).toEqual([{ action: 'BACK', to: OVERVIEW }]);
  });

  it('takes the place of its own entry with the tab, keeping the other parameters, when its address was opened directly', async () => {
    const route = await renderTab('new', [`${TAB}?grant=new&other=1`]);

    await cancel();

    await dialogGone();
    expect(route.at()).toBe(`${TAB}?other=1`);
    expect(route.navigations).toEqual([{ action: 'REPLACE', to: `${TAB}?other=1` }]);
    expect(route.entries()).toEqual([`${TAB}?other=1`]);
    expect(route.history.canGoBack()).toBe(false);
  });

  it('goes back for the grant of an entitlement whose slug reads as a number, which the router writes between quotes', async () => {
    const year = { ...API_CALLS, name: 'Year', slug: '2024' };
    server.use(
      handleListEntitlements({ body: pageOf([...ENTITLEMENTS, year]) }),
      handleListAddonEntitlements({ body: [{ ...seatsGrant(), entitlementSlug: '2024' }] }),
    );
    const route = await renderTab('2024', [TAB, `${TAB}?grant=%222024%22`]);
    await screen.findByRole('dialog');

    await cancel();

    await dialogGone();
    expect(route.at()).toBe(TAB);
    expect(route.navigations).toEqual([{ action: 'BACK', to: TAB }]);
  });

  it('goes back to the tab, and shows the way to the next version over it, when the version cannot be changed', async () => {
    serveAssign(() =>
      refusal(409, {
        code: 'AssignAddonEntitlement.BillingActive',
        detail: 'an instance with a live subscription holds this add-on version',
      }),
    );
    const route = await renderTab('new');
    await choose('API Calls');
    await userEvent.type(await screen.findByLabelText(/Value per unit/), '1000');

    await userEvent.click(await screen.findByRole('button', { name: 'Add entitlement' }));

    // The dialog of the refusal is the tab's own: it is there once the grant has been left.
    const frozen = await screen.findByRole('alertdialog');
    expect(within(frozen).getByRole('link', { name: 'Create a new version' })).toBeInTheDocument();
    await dialogGone();
    // A refusal ends the person's own write: it goes back like a close, so the tab is held once.
    expect(route.at()).toBe(TAB);
    expect(route.navigations).toEqual([{ action: 'BACK', to: TAB }]);
    expect(route.entries()).toEqual([TAB, `${TAB}?grant=new`]);
    expect(screen.getByRole('alertdialog')).toBe(frozen);
  });

  it('takes the place of its own entry with the tab, and shows the way to the next version over it, when the version cannot be changed and its address was opened directly', async () => {
    serveAssign(() =>
      refusal(409, {
        code: 'AssignAddonEntitlement.BillingActive',
        detail: 'an instance with a live subscription holds this add-on version',
      }),
    );
    const route = await renderTab('new', [`${TAB}?grant=new`]);
    await choose('API Calls');
    await userEvent.type(await screen.findByLabelText(/Value per unit/), '1000');

    await userEvent.click(await screen.findByRole('button', { name: 'Add entitlement' }));

    const frozen = await screen.findByRole('alertdialog');
    expect(within(frozen).getByRole('link', { name: 'Create a new version' })).toBeInTheDocument();
    await dialogGone();
    expect(route.at()).toBe(TAB);
    expect(route.navigations).toEqual([{ action: 'REPLACE', to: TAB }]);
    expect(route.entries()).toEqual([TAB]);
    expect(screen.getByRole('alertdialog')).toBe(frozen);
  });

  it('does nothing when it is left while the page the person went back to is still loading', async () => {
    let release!: () => void;
    const loading = new Promise<void>((resolve) => {
      release = resolve;
    });
    const entries = [OVERVIEW, `${TAB}?grant=new`];
    // The router of the helper holds the page the person goes back to.
    const route = await renderTab('new', entries, [
      { loader: () => loading, path: '/catalog/addons/$addonSlug' },
      TAB_ROUTE,
    ]);
    await screen.findByRole('dialog');

    // The back button, before the dialog is left: the router is pending on the page it leads to, the
    // history is already there, and the tab is drawn with that location.
    act(() => route.history.back());
    await waitFor(() => expect(route.router.state.status).toBe('pending'));
    route.navigations.length = 0;
    await cancel();

    expect(route.at()).toBe(OVERVIEW);
    expect(route.navigations).toEqual([]);

    release();
    await waitFor(() => expect(route.router.state.status).toBe('idle'));
    expect(route.at()).toBe(OVERVIEW);
    expect(route.navigations).toEqual([]);
    expect(route.entries()).toEqual(entries);
  });
});
