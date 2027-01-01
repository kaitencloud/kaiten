import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { Route as linkFeature } from '../$featureFlagSlug/link-feature';

// The dialog that links a flag to a Feature has an address of its own, over the Overview of the
// flag, which the route draws again since the page of a flag has tabs. It is left by going back to
// where it was opened from, so a dialog opened by its address alone takes the place of its own
// entry with the page of the flag. The tab and the dialog are stood in for, so that this test is
// about the route.

type DialogProps = {
  flagSlug: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
};

const mockDialog = vi.fn<(props: DialogProps) => void>();

vi.mock('@/features/feature-flags', () => ({
  FeatureFlagDetailOverviewTab: () => <p>overview</p>,
  LinkToFeatureDialog: (props: DialogProps) => {
    mockDialog(props);

    return (
      <button type="button" onClick={() => props.onOpenChange(false)}>
        close
      </button>
    );
  },
}));

const PAGE = '/feature-flags/dark-mode';
const PAGE_ROUTE = '/feature-flags/$featureFlagSlug';
const ADDRESS = `${PAGE}/link-feature`;

/** The route's own component, which reads its params from the route as the router gives them. */
function routeComponent() {
  vi.spyOn(linkFeature, 'useParams').mockReturnValue({
    featureFlagSlug: 'dark-mode',
  } as never);

  return linkFeature.options.component as ComponentType;
}

const close = async () =>
  userEvent
    .setup()
    .click(await screen.findByRole('button', { name: 'close' }));

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterEach(() => {
  mockDialog.mockClear();
  vi.restoreAllMocks();
});

describe('the route of the dialog that links a flag to a Feature', () => {
  it('draws the Overview of the flag with the dialog of that flag, open', async () => {
    const Component = routeComponent();
    await renderWithRouteHistory(<Component />, {
      entries: [ADDRESS],
      routes: [PAGE_ROUTE],
    });

    expect(await screen.findByText('overview')).toBeVisible();
    expect(mockDialog.mock.lastCall?.[0]).toMatchObject({
      flagSlug: 'dark-mode',
      open: true,
    });
  });

  it('goes back to the page it was opened from', async () => {
    const Component = routeComponent();
    const route = await renderWithRouteHistory(<Component />, {
      entries: [PAGE, ADDRESS],
      routes: [PAGE_ROUTE],
    });

    await close();

    expect(route.at()).toBe(PAGE);
    expect(route.navigations).toEqual([{ action: 'BACK', to: PAGE }]);
  });

  it('takes the place of its own entry with the page of the flag when its address was opened directly, and keeps its search', async () => {
    const Component = routeComponent();
    const route = await renderWithRouteHistory(<Component />, {
      entries: [`${ADDRESS}?from=mail`],
      routes: [PAGE_ROUTE],
    });

    await close();

    expect(route.at()).toBe(`${PAGE}?from=mail`);
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: `${PAGE}?from=mail` },
    ]);
    expect(route.entries()).toEqual([`${PAGE}?from=mail`]);
  });
});
