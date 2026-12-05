import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { Route } from './index';

type AddonFormDialogProps = {
  onClose: () => void;
  onSaved: (saved: { slug: string }) => void;
};

const mockAddonFormDialog = vi.fn<(props: AddonFormDialogProps) => void>();

vi.mock('@/features/addons', () => ({
  AddonFormDialog: (props: AddonFormDialogProps) => {
    mockAddonFormDialog(props);

    return (
      <div>
        <button
          type="button"
          onClick={() => props.onSaved({ slug: 'extra-projects' })}
        >
          saved
        </button>
        <button type="button" onClick={props.onClose}>
          close
        </button>
      </div>
    );
  },
  AddonsPageContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  addonFamiliesQueryOptions: { queryKey: ['addon-families'] },
}));

vi.mock('@/domains/billing', () => ({
  BillingNotFound: () => null,
  requireBillingCapability: vi.fn(),
}));

vi.mock('@/lib/i18n/config', () => ({ default: { t: (key: string) => key } }));

// The component the route draws. The generated route tree gives a file route its full path, and
// this test has no tree: the route is given the one the tree gives it.
const NewAddon = Route.options.component as ComponentType;
Object.defineProperty(Route, 'fullPath', { value: '/catalog/addons/new/' });

const LIST = '/catalog/addons';
const DIALOG = '/catalog/addons/new';
// The dialog that makes the next version of a family: its address carries the family.
const NEXT_VERSION = '/catalog/addons/new?family=extra-seats';
// The page of a version, which the dialog is opened from beside the list.
const VERSION = '/catalog/addons/extra-seats';

// The pages the dialog leads to or is opened from, so that the router resolves them.
const ROUTES = [LIST, '/catalog/addons/$addonSlug'];

/** The props of the last time the dialog was drawn. */
const latestProps = () => {
  const props = mockAddonFormDialog.mock.lastCall?.[0];
  if (!props) {
    throw new Error('the dialog was not drawn');
  }

  return props;
};

beforeEach(() => {
  // The creation of a family: the route's context holds no family.
  vi.spyOn(Route, 'useRouteContext').mockReturnValue({} as never);
});

afterEach(() => {
  mockAddonFormDialog.mockClear();
  vi.restoreAllMocks();
});

describe('the route that creates an add-on version', () => {
  it('goes back to where it was opened from when the dialog is closed', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(<NewAddon />, {
      entries: [VERSION, NEXT_VERSION],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(route.at()).toBe(VERSION);
    expect(route.navigations).toEqual([{ action: 'BACK', to: VERSION }]);
    // The dialog's entry is still above, as after a back.
    expect(route.entries()).toEqual([VERSION, NEXT_VERSION]);
  });

  it('takes the place of its own entry with the list, without the family, when its address was opened directly', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(<NewAddon />, {
      entries: [NEXT_VERSION],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(route.at()).toBe(LIST);
    expect(route.navigations).toEqual([{ action: 'REPLACE', to: LIST }]);
    expect(route.entries()).toEqual([LIST]);
    expect(route.history.canGoBack()).toBe(false);
  });

  it('takes the place of its own entry with the page of the version it created', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(<NewAddon />, {
      entries: [LIST, DIALOG],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'saved' }));

    expect(route.at()).toBe('/catalog/addons/extra-projects');
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: '/catalog/addons/extra-projects' },
    ]);
    // The list is below it, once; the creation dialog is in no entry.
    expect(route.entries()).toEqual([LIST, '/catalog/addons/extra-projects']);
  });

  it('does nothing when the answer of the creation comes while the page the person went back to is still loading', async () => {
    let release!: () => void;
    const loading = new Promise<void>((resolve) => {
      release = resolve;
    });
    const route = await renderWithRouteHistory(<NewAddon />, {
      entries: [LIST, DIALOG],
      routes: [
        { loader: () => loading, path: LIST },
        '/catalog/addons/$addonSlug',
      ],
    });

    await screen.findByRole('button', { name: 'saved' });
    const draws = mockAddonFormDialog.mock.calls.length;
    // The back button, before the answer: the router is pending on the page it leads to, the
    // history is already there, and the root draws the dialog with that location.
    act(() => route.history.back());
    await waitFor(() => expect(route.router.state.status).toBe('pending'));
    expect(mockAddonFormDialog.mock.calls.length).toBeGreaterThan(draws);
    route.navigations.length = 0;

    // The answer is called through the props of the latest render.
    act(() => latestProps().onSaved({ slug: 'extra-projects' }));
    act(() => latestProps().onClose());

    expect(route.at()).toBe(LIST);
    expect(route.navigations).toEqual([]);

    release();
    await waitFor(() => expect(route.router.state.status).toBe('idle'));
    expect(route.at()).toBe(LIST);
    expect(route.navigations).toEqual([]);
    expect(route.entries()).toEqual([LIST, DIALOG]);
  });
});
