import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { Route as addon } from './addons/$addonSlug/route';
import { Route as entitlement } from './entitlements/$entitlementSlug/route';
import { Route as licensesList } from './licenses/index';
import { Route as license } from './licenses/$licenseSlug/route';
import { Route as voucher } from './vouchers/$voucherId/index';

// The dialogs of the catalogue that a search parameter opens over their page: the edit of an
// entitlement, of an add-on version, of a license version and of a voucher (`?mode=configure`),
// and the settings of a family of licenses (`?familySettings=`). They stand over whichever path of
// their page the person is on, and are left by going back to where they were opened from. The
// dialogs are stood in for by one button each, so that this test is about the route and not about
// what the dialogs hold.
type DialogProps = {
  onClose?: () => void;
  onFamilyMissing?: () => void;
  onOpenChange?: (open: boolean) => void;
  onSaved?: (saved: { slug: string }) => void;
  onSuccess?: () => void;
};

const mockDialog = vi.fn<(props: DialogProps) => void>();

// What a dialog does to leave: the entitlement's reports the open state, the others close. What it
// does once what was typed is saved: the entitlement and the add-on report it, the others close.
function StandInDialog(props: DialogProps) {
  mockDialog(props);
  const close = () => (props.onClose ?? (() => props.onOpenChange?.(false)))();
  const save = () =>
    (props.onSaved ?? props.onSuccess ?? props.onClose)?.({ slug: 'seats' });

  return (
    <>
      <button type="button" onClick={close}>
        close
      </button>
      <button type="button" onClick={save}>
        save
      </button>
      <button type="button" onClick={() => props.onFamilyMissing?.()}>
        missing
      </button>
    </>
  );
}

function Page({ children }: { children?: ReactNode }) {
  return <div>{children}</div>;
}

vi.mock('@/domains/ai-credits', () => ({
  isAiEntitlement: () => false,
  requireAiAccess: vi.fn(),
  useAiAccess: () => ({ available: true }),
}));

vi.mock('@/domains/billing', () => ({
  BillingNotFound: () => null,
  BillingRouteError: () => null,
  getAddonTitle: () => 'Extra seats',
  requireBillingCapability: vi.fn(),
}));

vi.mock('@/features/addons', () => ({
  AddonDetailPage: Page,
  AddonFormDialog: (props: DialogProps) => <StandInDialog {...props} />,
  addonQueryOptions: () => ({ queryKey: ['addon'] }),
}));

vi.mock('@/features/entitlements', () => ({
  EntitlementDetailPageContent: Page,
  EntitlementFormDialog: (props: DialogProps) => <StandInDialog {...props} />,
  entitlementGroupsQueryOptions: { queryKey: ['groups'] },
  entitlementQueryOptions: () => ({ queryKey: ['entitlement'] }),
}));

// The search of the Licenses page stands in for the matrix's, which these dialogs do not read: the
// route extends it with `familySettings` and keeps any other parameter.
vi.mock('@/features/licenses', async () => ({
  licensesPageSearchSchema: (await import('zod')).z.object({}),
  entitlementsQueryOptions: { queryKey: ['entitlements'] },
  licenseMatrixQueryOptions: { queryKey: ['matrix'] },
  LicenseCommercialDialog: (props: DialogProps) => <StandInDialog {...props} />,
  LicenseDetailPage: Page,
  LicenseFamilySettingsDialog: (props: DialogProps) => (
    <StandInDialog {...props} />
  ),
  LicensesPageContent: Page,
  licenseFamiliesQueryOptions: { queryKey: ['families'] },
  licenseQueryOptions: () => ({ queryKey: ['license'] }),
  licensesWithInstancesQueryOptions: { queryKey: ['licenses'] },
}));

vi.mock('@/features/vouchers', () => ({
  VoucherDetailPage: Page,
  VoucherEditDialog: (props: DialogProps) => <StandInDialog {...props} />,
  voucherQueryOptions: () => ({ queryKey: ['voucher'] }),
}));

// The record the page is read for: the routes read it as it is, and the dialogs do not look at it.
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useSuspenseQuery: () => ({
    data: { name: 'Seats', slug: 'seats', status: 'ACTIVE', type: 'NUMBER' },
  }),
}));

// A page below the ones a test goes back to.
const CATALOGUE = '/catalog';

// Each route, the path of the page it leads over, and a page that is not that one.
const CASES = [
  {
    elsewhere: '/catalog/entitlements',
    elsewhereRoute: '/catalog/entitlements',
    name: 'edits an entitlement',
    page: '/catalog/entitlements/api-calls/usage',
    params: { entitlementSlug: 'api-calls' },
    route: entitlement,
    routes: ['/catalog/entitlements/$entitlementSlug/usage'],
  },
  {
    elsewhere: '/catalog/addons',
    elsewhereRoute: '/catalog/addons',
    name: 'edits an add-on version',
    page: '/catalog/addons/extra-seats/prices',
    params: { addonSlug: 'extra-seats' },
    route: addon,
    routes: ['/catalog/addons/$addonSlug/prices'],
  },
  {
    elsewhere: '/catalog/licenses',
    elsewhereRoute: '/catalog/licenses',
    name: 'edits a license version',
    page: '/catalog/licenses/pro-v4/prices',
    params: { licenseSlug: 'pro-v4' },
    route: license,
    routes: ['/catalog/licenses/$licenseSlug/prices'],
  },
  {
    elsewhere: '/catalog/vouchers',
    elsewhereRoute: '/catalog/vouchers',
    name: 'edits a voucher',
    page: '/catalog/vouchers/voucher-welcome',
    params: { voucherId: 'voucher-welcome' },
    route: voucher,
    routes: ['/catalog/vouchers/$voucherId'],
  },
] as const;

/** The route's own component, which reads its params and its search from the route as the router gives them. */
function routeComponent(
  route: (typeof CASES)[number]['route'] | typeof licensesList,
  params: object,
  search: object,
) {
  vi.spyOn(route, 'useParams').mockReturnValue(params as never);
  vi.spyOn(route, 'useSearch').mockReturnValue(search as never);

  return route.options.component as ComponentType;
}

/** The props of the last time the dialog was drawn. */
const latestProps = () => {
  const props = mockDialog.mock.lastCall?.[0];
  if (!props) {
    throw new Error('the dialog was not drawn');
  }

  return props;
};

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterEach(() => {
  mockDialog.mockClear();
  vi.restoreAllMocks();
});

describe.each(CASES)('the route of the dialog that $name', (testCase) => {
  const { elsewhere, elsewhereRoute, page, params, routes } = testCase;
  const address = `${page}?mode=configure`;
  const search = { mode: 'configure' };

  it.each(['close', 'save'])(
    'goes back to the page it was opened from, which stands under it, when the dialog is left by %s',
    async (button) => {
      const user = userEvent.setup();
      const Component = routeComponent(testCase.route, params, search);
      const route = await renderWithRouteHistory(<Component />, {
        entries: [page, address],
        routes: [...routes],
      });

      await user.click(await screen.findByRole('button', { name: button }));

      expect(route.at()).toBe(page);
      expect(route.navigations).toEqual([{ action: 'BACK', to: page }]);
      // The dialog's entry is still above, as after a back.
      expect(route.entries()).toEqual([page, address]);
    },
  );

  it('goes back to a page of another record when that is where it was opened from', async () => {
    const user = userEvent.setup();
    const Component = routeComponent(testCase.route, params, search);
    const route = await renderWithRouteHistory(<Component />, {
      entries: [elsewhere, address],
      routes: [elsewhereRoute, ...routes],
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(route.at()).toBe(elsewhere);
    expect(route.navigations).toEqual([{ action: 'BACK', to: elsewhere }]);
  });

  it('takes the place of its own entry with the page it stands over, without `mode`, when its address was opened directly', async () => {
    const user = userEvent.setup();
    const Component = routeComponent(testCase.route, params, search);
    const route = await renderWithRouteHistory(<Component />, {
      entries: [`${page}?mode=configure&other=1`],
      routes: [...routes],
    });

    await user.click(await screen.findByRole('button', { name: 'save' }));

    // The path is the one the dialog stands over, and the other parameters stay.
    expect(route.at()).toBe(`${page}?other=1`);
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: `${page}?other=1` },
    ]);
    expect(route.entries()).toEqual([`${page}?other=1`]);
    expect(route.history.canGoBack()).toBe(false);
  });

  it('does nothing when the dialog is left while the page the person went back to is still loading', async () => {
    let release!: () => void;
    const loading = new Promise<void>((resolve) => {
      release = resolve;
    });
    const Component = routeComponent(testCase.route, params, search);
    // The page the person goes back to has an entry below it: a close that was let through would go back one entry further.
    const entries = [CATALOGUE, elsewhere, address];
    const route = await renderWithRouteHistory(<Component />, {
      entries,
      routes: [{ loader: () => loading, path: elsewhereRoute }, ...routes],
    });

    await screen.findByRole('button', { name: 'close' });
    // The back button, before the dialog is left: the router is pending on the page it leads to,
    // the history is already there, and the root draws the dialog with that location.
    act(() => route.history.back());
    await waitFor(() => expect(route.router.state.status).toBe('pending'));
    route.navigations.length = 0;

    // The dialog is left through the props of the latest render, by the person and by its write.
    act(() => (latestProps().onClose ?? (() => latestProps().onOpenChange?.(false)))());
    act(() => (latestProps().onSaved ?? latestProps().onSuccess ?? latestProps().onClose)?.({ slug: 'seats' }));

    expect(route.at()).toBe(elsewhere);
    expect(route.navigations).toEqual([]);

    release();
    await waitFor(() => expect(route.router.state.status).toBe('idle'));
    expect(route.at()).toBe(elsewhere);
    expect(route.navigations).toEqual([]);
    expect(route.entries()).toEqual(entries);
  });
});

describe('the route of the dialog that edits the settings of a family of licenses', () => {
  const LIST = '/catalog/licenses';
  const ADDRESS = `${LIST}?familySettings=enterprise`;
  const search = { familySettings: 'enterprise' };
  // The page the dialog is opened from, other than the list.
  const VERSION = '/catalog/licenses/pro-v4';
  const ROUTES = [LIST, '/catalog/licenses/$licenseSlug'];

  it('goes back to the page it was opened from when the dialog is closed', async () => {
    const user = userEvent.setup();
    const Component = routeComponent(licensesList, {}, search);
    const route = await renderWithRouteHistory(<Component />, {
      entries: [VERSION, ADDRESS],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(route.at()).toBe(VERSION);
    expect(route.navigations).toEqual([{ action: 'BACK', to: VERSION }]);
    expect(route.entries()).toEqual([VERSION, ADDRESS]);
  });

  it('takes the place of its own entry with the list, keeping the other parameters, when its address was opened directly', async () => {
    const user = userEvent.setup();
    const Component = routeComponent(licensesList, {}, search);
    const route = await renderWithRouteHistory(<Component />, {
      entries: [`${ADDRESS}&other=1`],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(route.at()).toBe(`${LIST}?other=1`);
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: `${LIST}?other=1` },
    ]);
    expect(route.entries()).toEqual([`${LIST}?other=1`]);
  });

  it('takes the place of its own entry with the list for a family that does not exist, even when a page is below it', async () => {
    const user = userEvent.setup();
    const Component = routeComponent(licensesList, {}, search);
    const route = await renderWithRouteHistory(<Component />, {
      entries: [VERSION, ADDRESS],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'missing' }));

    // A family that is gone is dropped by the console: it is not a person leaving.
    expect(route.at()).toBe(LIST);
    expect(route.navigations).toEqual([{ action: 'REPLACE', to: LIST }]);
    expect(route.entries()).toEqual([VERSION, LIST]);
  });

  it('does nothing when the dialog is closed while the page the person went back to is still loading', async () => {
    let release!: () => void;
    const loading = new Promise<void>((resolve) => {
      release = resolve;
    });
    const Component = routeComponent(licensesList, {}, search);
    // The page the person goes back to has an entry below it: a close that was let through would go back one entry further.
    const entries = [CATALOGUE, VERSION, ADDRESS];
    const route = await renderWithRouteHistory(<Component />, {
      entries,
      routes: [{ loader: () => loading, path: '/catalog/licenses/$licenseSlug' }, LIST],
    });

    await screen.findByRole('button', { name: 'close' });
    act(() => route.history.back());
    await waitFor(() => expect(route.router.state.status).toBe('pending'));
    route.navigations.length = 0;

    act(() => latestProps().onClose?.());

    expect(route.at()).toBe(VERSION);
    expect(route.navigations).toEqual([]);

    release();
    await waitFor(() => expect(route.router.state.status).toBe('idle'));
    expect(route.at()).toBe(VERSION);
    expect(route.navigations).toEqual([]);
    expect(route.entries()).toEqual(entries);
  });
});
