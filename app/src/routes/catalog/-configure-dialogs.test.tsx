import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { Route as licensesList } from './licenses/index';

// The dialog of the catalogue that a search parameter opens over its page: the settings of a
// family of licenses (`?familySettings=`). It is left by going back to where it was opened from.
// The dialog is stood in for by one button each, so that this test is about the route and not
// about what the dialog holds. An entitlement is edited in place on its page, and has no
// `?mode=configure` dialog any more.
type DialogProps = {
  onClose?: () => void;
  onFamilyMissing?: () => void;
  onOpenChange?: (open: boolean) => void;
  onSaved?: (saved: { slug: string }) => void;
  onSuccess?: () => void;
};

const mockDialog = vi.fn<(props: DialogProps) => void>();

// What the dialog does to leave, and once what was typed is saved.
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

vi.mock('@/domains/billing', () => ({
  BillingNotFound: () => null,
  BillingRouteError: () => null,
  requireBillingCapability: vi.fn(),
}));

// The search of the Licenses page stands in for the matrix's, which these dialogs do not read: the
// route extends it with `familySettings` and keeps any other parameter.
vi.mock('@/features/licenses', async () => ({
  licensesPageSearchSchema: (await import('zod')).z.object({}),
  entitlementsQueryOptions: { queryKey: ['entitlements'] },
  licenseMatrixQueryOptions: { queryKey: ['matrix'] },
  LicenseFamilySettingsDialog: (props: DialogProps) => (
    <StandInDialog {...props} />
  ),
  LicensesPageContent: Page,
  licenseFamiliesQueryOptions: { queryKey: ['families'] },
  licensesWithInstancesQueryOptions: { queryKey: ['licenses'] },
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

/** The route's own component, which reads its params and its search from the route as the router gives them. */
function routeComponent(
  route: typeof licensesList,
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
