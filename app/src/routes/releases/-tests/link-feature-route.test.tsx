import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { Route as linkFeature } from '../$releaseSlug/link-feature';

// The dialog that links a release to a Feature has an address of its own, over the Overview of the
// release, which the route draws again since the page of a release has tabs. It is left by going
// back to where it was opened from, so a dialog opened by its address alone takes the place of its
// own entry with the page of the release. The tab and the dialog are stood in for, so that this
// test is about the route. That a session which may not link is sent back is in the test of the
// dialog, which asks to close, and end to end.

type DialogProps = {
  onOpenChange: (open: boolean) => void;
  open: boolean;
  releaseSlug: string;
};

const mockDialog = vi.fn<(props: DialogProps) => void>();

vi.mock('@/features/releases', () => ({
  LinkToFeatureDialog: (props: DialogProps) => {
    mockDialog(props);

    return (
      <button type="button" onClick={() => props.onOpenChange(false)}>
        close
      </button>
    );
  },
  ReleaseDetailOverviewTab: () => <p>overview</p>,
}));

const PAGE = '/releases/release-1-4-0';
const PAGE_ROUTE = '/releases/$releaseSlug';
const ADDRESS = `${PAGE}/link-feature`;

/** The route's own component, which reads its params from the route as the router gives them. */
function routeComponent() {
  vi.spyOn(linkFeature, 'useParams').mockReturnValue({
    releaseSlug: 'release-1-4-0',
  } as never);
  const Component = linkFeature.options.component as ComponentType;

  return <Component />;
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

describe('the route of the dialog that links a release to a Feature', () => {
  it('draws the Overview of the release with the dialog of that release, open', async () => {
    await renderWithRouteHistory(routeComponent(), {
      entries: [ADDRESS],
      routes: [PAGE_ROUTE],
    });

    expect(await screen.findByText('overview')).toBeVisible();
    expect(mockDialog.mock.lastCall?.[0]).toMatchObject({
      open: true,
      releaseSlug: 'release-1-4-0',
    });
  });

  it('goes back to the page it was opened from', async () => {
    const route = await renderWithRouteHistory(routeComponent(), {
      entries: [PAGE, ADDRESS],
      routes: [PAGE_ROUTE],
    });

    await close();

    expect(route.at()).toBe(PAGE);
    expect(route.navigations).toEqual([{ action: 'BACK', to: PAGE }]);
  });

  it('takes the place of its own entry with the page when its address was opened directly', async () => {
    const route = await renderWithRouteHistory(routeComponent(), {
      entries: [ADDRESS],
      routes: [PAGE_ROUTE],
    });

    await close();

    expect(route.at()).toBe(PAGE);
    expect(route.entries()).toEqual([PAGE]);
  });
});
