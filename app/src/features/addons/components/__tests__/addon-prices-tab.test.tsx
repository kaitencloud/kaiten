import { QueryClientProvider } from '@tanstack/react-query';
import { useRouterState } from '@tanstack/react-router';
import { act, screen, waitFor, within } from '@testing-library/react';
import { Suspense } from 'react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { NewAddonPrice, Price } from '@/api-client';
import {
  handleCreateAddonPrice,
  handleDeprecateAddonPrice,
  handleGetAddon,
  handleGetBillingCapabilities,
  handleListAddonEntitlements,
  handleListAddonPrices,
  handleListEntitlements,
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
import { buildAddonGrant, buildPrice } from '../../../../../e2e/app/_support/fixtures';
import { billingCapabilitiesProfiles } from '../../../../../e2e/app/_support/model/billing-capabilities';
import { addonPricesQueryOptions } from '@/domains/billing';
import { addonGrantsQueryOptions, addonQueryOptions, entitlementsQueryOptions } from '../../queries';
import { AddonPricesTab } from '../prices';
import {
  ENTITLEMENTS,
  SEATS_DRAFT,
  SEATS_V1,
  seatsGrant,
  STORAGE_ARCHIVED,
} from './addon-test-support';

const getAuthToken = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
// The router is the real one of the provider the tab is mounted in: the drawer leaves through its history.
vi.mock('@tanstack/react-router', async () =>
  (await import('./addon-test-support')).createAddonRouterModule(vi.fn(), true),
);

useBillingTexts();

const MONTHLY = buildPrice({
  billingPeriod: 'MONTHLY',
  displayLabel: 'Extra seat, monthly',
  displayOrder: 1,
  id: 'price-monthly',
  isDefault: true,
  unitAmountDecimal: '1000',
});
const MONTHLY_OLD = buildPrice({
  billingPeriod: 'MONTHLY',
  displayLabel: 'Extra seat, monthly (launch)',
  displayOrder: 2,
  id: 'price-monthly-old',
  unitAmountDecimal: '900',
});
const METERED = buildPrice({
  billingModel: 'USAGE_BASED',
  displayLabel: 'API calls, metered',
  displayOrder: 3,
  id: 'price-metered',
  metered: { entitlementSlug: 'api-calls', saleUnitFactor: '1', saleUnitPlural: null, saleUnitSingular: null },
  unitAmountDecimal: '0.1',
});
// What the version grants: the seats it adds, a stock, and the calls, a flow a price may meter.
const API_CALLS_GRANT = buildAddonGrant({
  addonSlug: SEATS_DRAFT.slug,
  behavior: 'ADD',
  entitlementSlug: 'api-calls',
  value: 5000,
});

beforeEach(() => {
  getAuthToken.mockResolvedValue(
    sessionToken(['read:billing', 'read:addons', 'write:addons']),
  );
  server.use(
    handleGetBillingCapabilities({ body: billingCapabilitiesProfiles.stackWithAddons() }),
    handleGetAddon({ body: SEATS_DRAFT }),
    handleListAddonPrices({ body: [MONTHLY] }),
    handleListAddonEntitlements({ body: [seatsGrant(), API_CALLS_GRANT] }),
    handleListEntitlements({ body: pageOf(ENTITLEMENTS) }),
  );
});

const OVERVIEW = `/catalog/addons/${SEATS_DRAFT.slug}`;
const TAB = `${OVERVIEW}/prices`;
// The route of the tab, as the route tree writes it: the drawer leaves for it.
const TAB_ROUTE = '/catalog/addons/$addonSlug/prices';

/** What the browser holds when a link of the tab opened the drawer: the tab, then the drawer over it. */
const openedFromTheTab = (priceParam?: string) =>
  priceParam === undefined ? [TAB] : [TAB, `${TAB}?price=${priceParam}`];

/**
 * The tab as its route draws it: the price it opens is the one the address holds, as the route's
 * search holds it, which follows the page the router has loaded and not the one it is going to.
 */
function TabAtItsAddress() {
  const price = useRouterState({
    select: (state) => (state.resolvedLocation?.search as { price?: string } | undefined)?.price,
  });

  return <AddonPricesTab addonSlug={SEATS_DRAFT.slug} priceParam={price} />;
}

type Routes = NonNullable<Parameters<typeof renderWithRouteHistory>[1]['routes']>;

/** The tab in the console's providers, on a history that is the test's to read: the drawer its address names leaves through it. */
async function renderTab(
  priceParam?: string,
  entries = openedFromTheTab(priceParam),
  routes: Routes = [TAB_ROUTE],
) {
  // What the route loads before the tab is drawn, so that the tab never suspends: a boundary that
  // shows its fallback and then reveals its content is held back by React for 300 ms.
  const client = createLoadedPageClient();
  await Promise.all([
    client.ensureQueryData(addonQueryOptions(SEATS_DRAFT.slug)),
    client.ensureQueryData(addonPricesQueryOptions(SEATS_DRAFT.slug)),
    client.ensureQueryData(addonGrantsQueryOptions(SEATS_DRAFT.slug)),
    client.ensureQueryData(entitlementsQueryOptions),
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

/** Records what the API is asked to price. */
function serveCreate(answer?: (body: NewAddonPrice) => Response) {
  const bodies: NewAddonPrice[] = [];
  server.use(
    handleCreateAddonPrice(async ({ request }) => {
      const body = (await request.json()) as NewAddonPrice;
      bodies.push(body);

      return (
        answer?.(body) ??
        HttpResponse.json(
          buildPrice({
            billingPeriod: body.billingPeriod,
            id: 'price-new',
            isDefault: Boolean(body.isDefault),
            unitAmountDecimal: body.unitAmountDecimal,
          }),
          { status: 201 },
        )
      );
    }),
  );

  return bodies;
}

const slot = async (period: 'ANNUAL' | 'MONTHLY') =>
  (await screen.findByRole('region', { name: 'Default price of each billing period' })).querySelector(
    `[data-period="${period}"]`,
  ) as HTMLElement;

describe('the prices of a version', () => {
  it('say, for each period it is sold for, which price bills it, and a missing annual price before a customer meets the refusal', async () => {
    await renderTab();

    const monthly = await slot('MONTHLY');
    const annual = await slot('ANNUAL');

    expect(monthly).toHaveAttribute('data-status', 'default');
    expect(within(monthly).getByText('$10.00/month')).toBeInTheDocument();
    expect(annual).toHaveAttribute('data-status', 'missing');
    expect(annual).toHaveTextContent(
      'cannot be attached to a subscription with annual billing',
    );
  });

  it('list the flat fees with their default and their deprecation, in the order the API lists them', async () => {
    server.use(
      handleListAddonPrices({
        body: [MONTHLY, { ...MONTHLY_OLD, status: 'DEPRECATED', deprecatedAt: '2026-06-01T00:00:00.000Z' }],
      }),
    );
    await renderTab();

    expect(await screen.findByText('Extra seat, monthly')).toBeInTheDocument();
    expect(screen.getByText('Extra seat, monthly (launch)')).toBeInTheDocument();
    expect(screen.getByText('Default')).toBeInTheDocument();
    expect(screen.getByText(/Deprecated Jun/)).toBeInTheDocument();
  });

  it('list the metered prices beside the flat fees, with what each measures and what it charges per unit', async () => {
    server.use(
      handleListAddonPrices({
        body: [
          MONTHLY,
          METERED,
          { ...METERED, billingModel: 'OVERAGE', displayLabel: 'Seats, overage', id: 'price-overage', metered: { entitlementSlug: 'seats', saleUnitFactor: '1', saleUnitPlural: null, saleUnitSingular: null } },
        ],
      }),
    );
    await renderTab();

    const metered = (await screen.findByText('API calls, metered')).closest('tr') as HTMLElement;
    const overage = screen.getByText('Seats, overage').closest('tr') as HTMLElement;

    expect(screen.getByText('Extra seat, monthly', { selector: 'span' })).toBeInTheDocument();
    expect(within(metered).getByText('Usage-based')).toBeInTheDocument();
    // What it measures: the entitlement by its name, and what it counts.
    expect(within(metered).getByText('API Calls')).toBeInTheDocument();
    expect(within(metered).getByText('Summed, resets every month')).toBeInTheDocument();
    expect(within(metered).getByText('$0.001')).toBeInTheDocument();
    expect(within(metered).getByText('In arrears')).toBeInTheDocument();
    expect(within(overage).getByText('Overage')).toBeInTheDocument();
    // An overage bills above what the instance holds: the add-on's grant alone does not say how much.
    expect(
      within(overage).getByText(
        'Bills the usage above the limit the instance holds: its license and its add-ons together',
      ),
    ).toBeInTheDocument();
  });

  it('expect no price of a period of a version that only meters usage, which attaches to any', async () => {
    server.use(handleListAddonPrices({ body: [METERED] }));
    await renderTab();

    await screen.findByText('API calls, metered');

    expect(screen.queryByRole('region', { name: 'Default price of each billing period' })).toBeNull();
  });

  it('may be added to a version that is not archived, by a session that may write', async () => {
    await renderTab();

    expect(await screen.findByRole('link', { name: 'Add price' })).toHaveAttribute(
      'href',
      '/catalog/addons/extra-seats-v2/prices?price=new',
    );
  });

  it('may not be added to an archived version, whose note says what it means', async () => {
    server.use(handleGetAddon({ body: STORAGE_ARCHIVED }));
    await renderTab();

    await screen.findByRole('region', { name: 'Default price of each billing period' });

    expect(screen.queryByRole('link', { name: 'Add price' })).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('takes no new price');
  });

  it('offer a new version beside the note of one that has been on sale', async () => {
    server.use(handleGetAddon({ body: SEATS_V1 }));
    await renderTab();

    expect(await screen.findByRole('link', { name: 'New Version' })).toHaveAttribute(
      'href',
      '/catalog/addons/new?family=extra-seats',
    );
  });
});

describe('adding a price', () => {
  const fill = async (amount: string) => {
    await userEvent.type(await screen.findByLabelText(/Amount per unit/), amount);
  };
  const create = () => screen.findByRole('button', { name: 'Create price' });

  it('sends a flat fee, its amount in minor units, and the display order after the last price', async () => {
    const bodies = serveCreate();
    server.use(handleListAddonPrices({ body: [MONTHLY, MONTHLY_OLD] }));
    const route = await renderTab('new');

    await fill('12.50');
    await userEvent.click(await create());

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      billingModel: 'FLAT_FEE',
      billingPeriod: 'MONTHLY',
      billingTiming: 'ADVANCE',
      currency: 'USD',
      displayOrder: 3,
      isDefault: false,
      unitAmountDecimal: '1250',
    });
    // The drawer is left by going back to the tab it was opened from.
    await waitFor(() => expect(route.at()).toBe(TAB));
    expect(route.navigations).toEqual([{ action: 'BACK', to: TAB }]);
  });

  it('is the default of a period that has none, which is the price that bills it', async () => {
    const bodies = serveCreate();
    server.use(handleListAddonPrices({ body: [] }));
    await renderTab('new');

    await fill('10');
    await userEvent.click(await create());

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]?.isDefault).toBe(true);
    // The first price has no display order of its own to follow.
    expect(bodies[0]?.displayOrder).toBeUndefined();
  });

  it('takes the currency of the version, which it locks', async () => {
    server.use(handleListAddonPrices({ body: [{ ...MONTHLY, currency: 'EUR' }] }));
    await renderTab('new');

    const currency = await screen.findByLabelText(/Currency/);

    expect(currency).toHaveValue('EUR');
    expect(currency).toBeDisabled();
  });

  it('asks before it takes the place of the default of its period, naming the price it replaces, and sends nothing until the answer is yes', async () => {
    const bodies = serveCreate();
    await renderTab('new');
    await fill('15');
    // The period already has a default: the new price is not one unless the person says so.
    await userEvent.click(await screen.findByRole('checkbox', { name: /Default price of this period/ }));

    await userEvent.click(await create());

    const question = await screen.findByRole('alertdialog');
    expect(question).toHaveTextContent('Extra seat, monthly');
    expect(question).toHaveTextContent('$10.00/month');
    expect(bodies).toEqual([]);

    await userEvent.click(within(question).getByRole('button', { name: 'Cancel' }));
    expect(bodies).toEqual([]);
    await userEvent.click(await create());
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Replace the default' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ isDefault: true, unitAmountDecimal: '1500' });
  });

  it('sends one price for two answers to the replacement given in the same task, and takes no other while it is out', async () => {
    let answer!: () => void;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const bodies: NewAddonPrice[] = [];
    server.use(
      handleCreateAddonPrice(async ({ request }) => {
        bodies.push((await request.json()) as NewAddonPrice);
        await held;

        return HttpResponse.json(buildPrice({ id: 'price-new', unitAmountDecimal: '1500' }), { status: 201 });
      }),
    );
    const route = await renderTab('new');
    await fill('15');
    await userEvent.click(await screen.findByRole('checkbox', { name: /Default price of this period/ }));
    await userEvent.click(await create());
    const confirm = within(await screen.findByRole('alertdialog')).getByRole('button', {
      name: 'Replace the default',
    });

    act(() => {
      confirm.click();
      confirm.click();
    });

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(async () => expect(await create()).toHaveAttribute('aria-disabled', 'true'));
    // It keeps the focus, so a press still reaches it: it asks nothing and sends nothing.
    await userEvent.click(await create());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    answer();
    await waitFor(() => expect(route.at()).toBe(TAB));
    expect(bodies).toHaveLength(1);
  });

  it('moves the focus to the amount the API refuses once the replacement was confirmed, and sends again', async () => {
    let answer!: () => void;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const bodies: NewAddonPrice[] = [];
    server.use(
      handleCreateAddonPrice(async ({ request }) => {
        bodies.push((await request.json()) as NewAddonPrice);
        await held;

        return refusal(422, {
          code: 'CreateAddonPrice.InvalidAmount',
          detail: 'unitAmountDecimal is a decimal string of minor units',
          errors: [{ location: 'body.unitAmountDecimal', message: 'unitAmountDecimal is a decimal string of minor units' }],
        });
      }),
    );
    await renderTab('new');
    await fill('15');
    await userEvent.click(await screen.findByRole('checkbox', { name: /Default price of this period/ }));
    const replace = async () => {
      await userEvent.click(await create());
      await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Replace the default' }));
    };

    await replace();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    const button = await create();
    await waitFor(() => expect(button.matches(':disabled, [aria-disabled="true"]')).toBe(true));
    // A browser takes the focus off a button that is natively disabled, jsdom does not.
    if (button.matches(':disabled')) act(() => button.blur());
    answer();

    const amount = screen.getByLabelText(/Amount per unit/);
    await waitFor(() => expect(amount).toHaveFocus());
    expect(bodies).toHaveLength(1);

    await userEvent.type(amount, '0');
    await replace();

    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toMatchObject({ unitAmountDecimal: '15000' });
  });

  it('shows the refusal of the amount on its field, in the words of the API', async () => {
    serveCreate(() =>
      refusal(422, {
        code: 'CreateAddonPrice.InvalidAmount',
        detail: 'unitAmountDecimal is a decimal string of minor units',
        errors: [{ location: 'body.unitAmountDecimal', message: 'unitAmountDecimal is a decimal string of minor units' }],
      }),
    );
    const route = await renderTab('new');
    await fill('10');

    await userEvent.click(await create());

    expect(await screen.findByText('unitAmountDecimal is a decimal string of minor units')).toBeInTheDocument();
    expect(route.navigations).toEqual([]);
  });

  it('shows the refusal of another currency on the currency', async () => {
    serveCreate(() =>
      refusal(422, {
        code: 'CreateAddonPrice.CurrencyMismatch',
        detail: 'this add-on version already has prices in another currency',
      }),
    );
    await renderTab('new');
    await fill('10');

    await userEvent.click(await create());

    expect(await screen.findByText('this add-on version already has prices in another currency')).toBeInTheDocument();
  });

  describe('a metered price', () => {
    const shape = async (name: RegExp) =>
      userEvent.click(await screen.findByRole('button', { name }));
    const entitlement = async (name: RegExp) =>
      userEvent.click(await screen.findByRole('button', { name }));
    // The label of the amount names the unit once an entitlement is picked.
    const fillAmount = async (amount: string) =>
      userEvent.type(await screen.findByLabelText(/Amount/), amount);

    it('measures an entitlement the version grants, in arrears, and sends no period and no default', async () => {
      const bodies = serveCreate();
      const route = await renderTab('new');

      await shape(/^Usage-based/);
      // The seats are a stock: listed, disabled, with the way to sell them; the calls are a flow.
      expect(await screen.findByRole('button', { name: /^Seats/ })).toHaveAttribute('aria-disabled', 'true');
      await entitlement(/^API Calls/);
      await fillAmount('0.075');
      expect(await screen.findByText('Reads as $0.075 per API Calls')).toBeInTheDocument();
      await userEvent.click(await create());

      await waitFor(() => expect(bodies).toHaveLength(1));
      expect(bodies[0]).toEqual({
        billingModel: 'USAGE_BASED',
        billingTiming: 'ARREARS',
        currency: 'USD',
        displayOrder: 2,
        meteredEntitlementSlug: 'api-calls',
        unitAmountDecimal: '7.5',
      });
      await waitFor(() => expect(route.at()).toBe(TAB));
      expect(route.navigations).toEqual([{ action: 'BACK', to: TAB }]);
    });

    it('says to bill a stock as a flat fee with a quantity, since its own price is where a stock is sold', async () => {
      await renderTab('new');

      await shape(/^Usage-based/);

      expect(
        await screen.findByText(/cannot be metered: bill it as a flat fee with a quantity/),
      ).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'See the add-ons' })).toBeNull();
    });

    it('does not ask to replace the default of a period for the flag it kept from the flat fee, which it never sends', async () => {
      const bodies = serveCreate();
      await renderTab('new');
      await userEvent.click(await screen.findByRole('checkbox', { name: /Default price of this period/ }));
      await shape(/^Usage-based/);
      await entitlement(/^API Calls/);
      await fillAmount('1');

      await userEvent.click(await create());

      await waitFor(() => expect(bodies).toHaveLength(1));
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(bodies[0]).toMatchObject({ billingModel: 'USAGE_BASED', meteredEntitlementSlug: 'api-calls' });
      expect(bodies[0]).not.toHaveProperty('isDefault');
    });

    it('has no period, no timing to choose and no default, and says why the timing is not chosen', async () => {
      await renderTab('new');

      await screen.findByLabelText(/Billing period/);
      await shape(/^Overage/);

      expect(screen.queryByLabelText(/Billing period/)).toBeNull();
      expect(screen.queryByLabelText(/Billing timing/)).toBeNull();
      expect(screen.queryByRole('checkbox', { name: /Default price of this period/ })).toBeNull();
      expect(
        screen.getByText('A metered price is always billed in arrears: usage cannot be billed before it happens.'),
      ).toBeInTheDocument();
      // An overage on any flow the version grants: the allowance is the instance's.
      expect(
        within(await screen.findByRole('button', { name: /^API Calls/ })).getByText(
          'Bills the usage above the limit the instance holds: its license and its add-ons together',
        ),
      ).toBeInTheDocument();
    });

    it('asks for the entitlement before it asks the API', async () => {
      const bodies = serveCreate();
      await renderTab('new');
      await shape(/^Usage-based/);
      await fillAmount('1');

      await userEvent.click(await create());

      expect(await screen.findByText('Pick the entitlement this price measures.')).toBeInTheDocument();
      expect(bodies).toEqual([]);
    });

    it('does not offer an entitlement an active price of the version already meters', async () => {
      server.use(handleListAddonPrices({ body: [MONTHLY, METERED] }));
      await renderTab('new');

      await shape(/^Usage-based/);

      // The calls are measured already; the seats, a stock, are listed and cannot be picked.
      expect(await screen.findByRole('button', { name: /^Seats/ })).toHaveAttribute('aria-disabled', 'true');
      expect(screen.queryByRole('button', { name: /^API Calls/ })).toBeNull();
    });

    it('keeps the entitlement picked while it still can be, when the shape changes', async () => {
      const bodies = serveCreate();
      await renderTab('new');
      await shape(/^Usage-based/);
      await entitlement(/^API Calls/);
      await shape(/^Overage/);
      await fillAmount('2');

      await userEvent.click(await create());

      await waitFor(() => expect(bodies).toHaveLength(1));
      expect(bodies[0]).toMatchObject({ billingModel: 'OVERAGE', meteredEntitlementSlug: 'api-calls' });
    });

    it.each([
      ['CreateAddonPrice.EntitlementAlreadyMetered', 'another active price of this add-on version already meters this entitlement'],
      ['CreateAddonPrice.EntitlementIsStock', 'only an entitlement with a reset period can be metered'],
      ['CreateAddonPrice.EntitlementNotGranted', 'the add-on version does not grant this entitlement'],
      ['CreateAddonPrice.UnsupportedAggregation', 'only a SUM or COUNT entitlement can be metered'],
      ['CreateAddonPrice.UnsupportedEntitlementType', 'only a NUMBER or NUMBER_AI_CREDIT entitlement can be metered'],
    ])('shows %s on the entitlement, in the words of the API', async (code, detail) => {
      serveCreate(() => refusal(422, { code, detail }));
      const route = await renderTab('new');
      await shape(/^Usage-based/);
      await entitlement(/^API Calls/);
      await fillAmount('1');

      await userEvent.click(await create());

      expect(await screen.findByText(detail)).toBeInTheDocument();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(route.navigations).toEqual([]);
    });

    it('takes the refusal off the entitlement once another is picked', async () => {
      serveCreate(() =>
        refusal(422, {
          code: 'CreateAddonPrice.EntitlementAlreadyMetered',
          detail: 'another active price of this add-on version already meters this entitlement',
        }),
      );
      await renderTab('new');
      await shape(/^Usage-based/);
      await entitlement(/^API Calls/);
      await fillAmount('1');
      await userEvent.click(await create());
      await screen.findByText(/already meters this entitlement/);

      await shape(/^Overage/);
      await entitlement(/^API Calls/);

      expect(screen.getByText(/already meters this entitlement/)).toBeInTheDocument();
    });
  });

  it('leads to a new version when an instance with a live subscription holds this one', async () => {
    serveCreate(() =>
      refusal(409, {
        code: 'CreateAddonPrice.BillingActive',
        detail: 'an instance with a live subscription holds this add-on version',
      }),
    );
    await renderTab('new');
    await fill('10');

    await userEvent.click(await create());

    const frozen = await screen.findByRole('alertdialog');
    expect(within(frozen).getByRole('link', { name: 'Create a new version' })).toBeInTheDocument();
  });

  it('leaves a link to a drawer that cannot open: an archived version, or a session that may not write, by taking the place of its entry', async () => {
    server.use(handleGetAddon({ body: STORAGE_ARCHIVED }));
    await renderTab('new');

    const left = await screen.findByTestId('left');
    expect(left).toHaveAttribute('data-to', '/catalog/addons/$addonSlug/prices');
    expect(left).toHaveAttribute('data-replace', 'true');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('deprecating a price', () => {
  beforeEach(() => {
    server.use(handleListAddonPrices({ body: [MONTHLY, MONTHLY_OLD] }));
  });

  it('is not offered for the default of a period, which bills every instance holding the version: the button is there, disabled', async () => {
    await renderTab();

    const button = await screen.findByRole('button', { name: /Deprecate Extra seat, monthly$/ });

    // Focusable, so that the keyboard reaches the way out it points to: it is
    // disabled for assistive technology, not removed.
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(button);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('asks first, and says what deprecating changes and what it does not', async () => {
    const deprecated = vi.fn();
    server.use(
      handleDeprecateAddonPrice(({ params }) => {
        deprecated(params.priceId);

        return HttpResponse.json({ ...MONTHLY_OLD, status: 'DEPRECATED' });
      }),
    );
    await renderTab();

    await userEvent.click(await screen.findByRole('button', { name: /Deprecate Extra seat, monthly \(launch\)/ }));
    const question = await screen.findByRole('alertdialog');
    expect(deprecated).not.toHaveBeenCalled();
    expect(question).toHaveTextContent('already billed');

    await userEvent.click(within(question).getByRole('button', { name: 'Deprecate' }));

    await waitFor(() => expect(deprecated).toHaveBeenCalledWith('price-monthly-old'));
  });

  it('says a metered price produces no line from the next invoice, rather than that the instances billed from it keep being', async () => {
    const deprecated = vi.fn();
    server.use(
      handleListAddonPrices({ body: [MONTHLY, METERED] }),
      handleDeprecateAddonPrice(({ params }) => {
        deprecated(params.priceId);

        return HttpResponse.json({ ...METERED, status: 'DEPRECATED' });
      }),
    );
    await renderTab();

    await userEvent.click(await screen.findByRole('button', { name: 'Deprecate API calls, metered' }));
    const question = await screen.findByRole('alertdialog');

    expect(question).toHaveTextContent('produces no line from the next invoice on');
    expect(question).not.toHaveTextContent('keep being billed');
    await userEvent.click(within(question).getByRole('button', { name: 'Deprecate' }));
    await waitFor(() => expect(deprecated).toHaveBeenCalledWith('price-metered'));
  });

  it('shows a refusal in the dialog, which stays open, and gives it the focus', async () => {
    server.use(
      handleDeprecateAddonPrice(() =>
        refusal(409, {
          code: 'DeprecateAddonPrice.IsDefault',
          detail: 'the default price of a period bills every instance holding this version',
        }),
      ),
    );
    await renderTab();

    await userEvent.click(await screen.findByRole('button', { name: /Deprecate Extra seat, monthly \(launch\)/ }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Deprecate' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('bills every instance holding this version');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    await waitFor(() => expect(alert).toHaveFocus());
  });

  it('is not offered to a session that may not write add-ons', async () => {
    getAuthToken.mockResolvedValue(sessionToken(['read:billing', 'read:addons']));
    await renderTab();

    await screen.findByText('Extra seat, monthly (launch)');

    expect(screen.queryByRole('button', { name: /Deprecate/ })).toBeNull();
  });

  it('is not offered for a price already deprecated', async () => {
    server.use(
      handleListAddonPrices({
        body: [MONTHLY, { ...MONTHLY_OLD, status: 'DEPRECATED' } as Price],
      }),
    );
    await renderTab();

    await screen.findByText('Extra seat, monthly (launch)');

    expect(screen.queryByRole('button', { name: /Deprecate Extra seat, monthly \(launch\)/ })).toBeNull();
  });
});

describe('leaving the drawer of a price', () => {
  const cancel = async () =>
    userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  const drawerGone = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  it.each(['Cancel', 'Escape'])('goes back to the tab it was opened from with %s', async (way) => {
    const route = await renderTab('new');
    await screen.findByRole('dialog');

    if (way === 'Escape') {
      await userEvent.keyboard('{Escape}');
    } else {
      await cancel();
    }

    await drawerGone();
    expect(route.at()).toBe(TAB);
    expect(route.navigations).toEqual([{ action: 'BACK', to: TAB }]);
    // The drawer's entry is still above, as after a back.
    expect(route.entries()).toEqual([TAB, `${TAB}?price=new`]);
  });

  it('goes back to the page it was opened from when that is not the tab', async () => {
    const route = await renderTab('new', [OVERVIEW, `${TAB}?price=new`]);

    await cancel();

    await drawerGone();
    expect(route.at()).toBe(OVERVIEW);
    expect(route.navigations).toEqual([{ action: 'BACK', to: OVERVIEW }]);
  });

  it('takes the place of its own entry with the tab, keeping the other parameters, when its address was opened directly', async () => {
    const route = await renderTab('new', [`${TAB}?price=new&other=1`]);

    await cancel();

    await drawerGone();
    expect(route.at()).toBe(`${TAB}?other=1`);
    expect(route.navigations).toEqual([{ action: 'REPLACE', to: `${TAB}?other=1` }]);
    expect(route.entries()).toEqual([`${TAB}?other=1`]);
    expect(route.history.canGoBack()).toBe(false);
  });

  it('goes back to the tab, and shows the way to the next version over it, when the version cannot be changed', async () => {
    serveCreate(() =>
      refusal(409, {
        code: 'CreateAddonPrice.BillingActive',
        detail: 'an instance with a live subscription holds this add-on version',
      }),
    );
    const route = await renderTab('new');
    await userEvent.type(await screen.findByLabelText(/Amount per unit/), '10');

    await userEvent.click(await screen.findByRole('button', { name: 'Create price' }));

    // The dialog of the refusal is the tab's own: it is there once the drawer has been left.
    const frozen = await screen.findByRole('alertdialog');
    expect(within(frozen).getByRole('link', { name: 'Create a new version' })).toBeInTheDocument();
    await drawerGone();
    // A refusal ends the person's own write: it goes back like a close, so the tab is held once.
    expect(route.at()).toBe(TAB);
    expect(route.navigations).toEqual([{ action: 'BACK', to: TAB }]);
    expect(route.entries()).toEqual([TAB, `${TAB}?price=new`]);
    expect(screen.getByRole('alertdialog')).toBe(frozen);
  });

  it('takes the place of its own entry with the tab, and shows the way to the next version over it, when the version cannot be changed and its address was opened directly', async () => {
    serveCreate(() =>
      refusal(409, {
        code: 'CreateAddonPrice.BillingActive',
        detail: 'an instance with a live subscription holds this add-on version',
      }),
    );
    const route = await renderTab('new', [`${TAB}?price=new`]);
    await userEvent.type(await screen.findByLabelText(/Amount per unit/), '10');

    await userEvent.click(await screen.findByRole('button', { name: 'Create price' }));

    // The dialog of the refusal is the tab's own: it is there once the drawer has been left.
    const frozen = await screen.findByRole('alertdialog');
    expect(within(frozen).getByRole('link', { name: 'Create a new version' })).toBeInTheDocument();
    await drawerGone();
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
    const entries = [OVERVIEW, `${TAB}?price=new`];
    // The router of the helper holds the page the person goes back to.
    const route = await renderTab('new', entries, [
      { loader: () => loading, path: '/catalog/addons/$addonSlug' },
      TAB_ROUTE,
    ]);
    await screen.findByRole('dialog');

    // The back button, before the drawer is left: the router is pending on the page it leads to, the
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
