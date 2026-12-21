import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { LicensesPageContent } from '../pages/licenses-page-content';

// The Licenses page chooses between the list and the matrix with the switch of the views,
// which each view draws in its own toolbar.

const navigate = vi.hoisted(() => vi.fn());

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
  useNavigate: () => navigate,
}));
vi.mock('@/domains/billing', () => ({ useCanPerform: () => true }));
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useSuspenseQuery: () => ({ data: [] }),
}));
vi.mock('../../queries', () => ({
  licenseFamiliesQueryOptions: {},
  licensesWithInstancesQueryOptions: {},
}));
vi.mock('../license-list', () => ({
  LicenseList: ({ actions }: { actions: ReactNode }) => (
    <div data-testid="list-view">{actions}</div>
  ),
}));
vi.mock('../matrix', () => ({
  LicenseMatrix: ({ actions }: { actions: ReactNode }) => (
    <div data-testid="matrix-view">{actions}</div>
  ),
}));

useBillingTexts();

beforeEach(() => navigate.mockClear());

describe('LicensesPageContent', () => {
  it('opens on the list, with the switch in the toolbar of the list and the list pressed, and no tabs', () => {
    render(<LicensesPageContent />);

    expect(screen.getByRole('heading', { name: 'Licenses' })).toBeVisible();
    expect(screen.getByTestId('list-view')).toBeVisible();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Matrix' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Licenses view' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Matrix' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows the matrix for ?view=matrix, with the same switch in its toolbar and the matrix pressed', () => {
    render(<LicensesPageContent search={{ view: 'matrix' }} />);

    expect(screen.getByTestId('matrix-view')).toBeVisible();
    expect(screen.queryByTestId('list-view')).toBeNull();
    expect(screen.getByRole('button', { name: 'Matrix' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('draws the switch and then the button that creates a licence in both views, the same', () => {
    const order = () =>
      within(screen.getByTestId(/-view$/)).getAllByRole('button').map((b) => b.textContent);
    const { unmount } = render(<LicensesPageContent />);
    expect(order()).toEqual(['List', 'Matrix']);
    expect(screen.getByRole('link', { name: 'New License' })).toHaveAttribute('href', '/catalog/licenses/new');
    unmount();

    render(<LicensesPageContent search={{ view: 'matrix' }} />);
    expect(order()).toEqual(['List', 'Matrix']);
    expect(screen.getByRole('link', { name: 'New License' })).toHaveAttribute('href', '/catalog/licenses/new');
  });

  it('goes to the matrix through the address of the matrix, and back to the list through the address of the list', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<LicensesPageContent />);

    await user.click(screen.getByRole('button', { name: 'Matrix' }));
    expect(navigate).toHaveBeenLastCalledWith({
      search: { view: 'matrix' },
      to: '/catalog/licenses',
    });
    unmount();

    render(<LicensesPageContent search={{ diff: true, view: 'matrix' }} />);
    await user.click(screen.getByRole('button', { name: 'List' }));
    expect(navigate).toHaveBeenLastCalledWith({
      search: {},
      to: '/catalog/licenses',
    });
  });
});
