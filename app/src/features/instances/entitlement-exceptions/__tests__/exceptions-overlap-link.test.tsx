import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { EntitlementException, EntitlementUsage } from '@/api-client';
import {
  handleCreateEntitlementException,
  handleGetEntitlementsUsageMetrics,
  handleListEntitlementExceptions,
} from '@/api-client/msw.gen';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  createTestClient,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { buildEntitlement } from '../../../../../e2e/app/_support/fixtures';
import { CreateExceptionDialog } from '../create-exception-dialog';

// The dialog that creates an exception tells, when the API finds another exception over the same
// period, which one it is and links to the dialog that ends it. That link hands over from one
// dialog to the other: it takes the place of the first dialog's entry, so that the second is left
// for the tab and not for an emptied first dialog.

const SSO = buildEntitlement({ name: 'SSO', slug: 'sso', type: 'BOOLEAN' });
const existing: EntitlementException = {
  createdAt: '2026-10-01T00:00:00Z',
  endsAt: null,
  entitlementSlug: 'sso',
  entitlementType: 'BOOLEAN',
  id: 'exception-1',
  instanceSlug: 'test',
  kind: 'SET',
  reason: 'Private reason',
  revokedAt: null,
  startsAt: '2026-10-01T00:00:00Z',
  status: 'ACTIVE',
  value: false,
};
const usage: EntitlementUsage = {
  entitlementId: SSO.id,
  entitlementSlug: 'sso',
  licenseId: 'license',
  licenseSlug: 'pro',
  limit: { type: 'boolean', value: true },
  source: 'license',
  value: { type: 'boolean', value: true },
};

vi.mock('@/components/theme-provider', () => ({
  useTheme: () => ({ theme: 'dark' }),
}));
vi.mock('@/domains/billing', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/domains/billing')>()),
  useGrantedScopes: () => ({ isPending: false, scopes: null }),
}));
vi.mock('../../components/instance-detail/instance-detail-context', () => ({
  useInstanceDetail: () => ({
    entitlements: [SSO],
    instance: { id: 'test', name: 'Test', slug: 'test' },
  }),
}));

useBillingTexts();

const TAB = '/customers/instances/test/entitlements';
const CREATE = `${TAB}/exceptions/new`;
const REVOKE = `${TAB}/exceptions/exception-1/revoke`;
const PAGES = [
  '/customers/instances/$instanceSlug/entitlements',
  '/customers/instances/$instanceSlug/entitlements/exceptions/$exceptionId/revoke',
];

beforeEach(() => {
  server.use(
    handleListEntitlementExceptions(() => HttpResponse.json([existing])),
    handleGetEntitlementsUsageMetrics(() => HttpResponse.json([usage])),
    handleCreateEntitlementException(() =>
      HttpResponse.json(
        {
          code: 'CreateEntitlementException.Overlap',
          detail: 'Overlap',
          errors: [{ value: { exceptionId: existing.id } }],
        },
        { status: 409 },
      ),
    ),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={createTestClient()}>
      <TooltipProvider>{children}</TooltipProvider>
    </QueryClientProvider>
  );
}

/**
 * Opens the dialog at its address, fills it and sends it: the API answers that the period overlaps.
 * `onClose` is what the route gives the dialog to leave it.
 */
async function sendOverlapping(entries: string[]) {
  const onClose = vi.fn();
  const route = await renderWithRouteHistory(
    <Providers>
      <CreateExceptionDialog onClose={onClose} />
    </Providers>,
    { entries, routes: PAGES },
  );
  const dialog = await screen.findByRole('dialog');
  await userEvent.click(
    within(dialog).getByRole('combobox', { name: /^Entitlement/ }),
  );
  await userEvent.click(await screen.findByRole('option', { name: 'SSO' }));
  await userEvent.type(within(dialog).getByLabelText(/^Reason/), 'Overlap pilot');
  await userEvent.click(
    within(dialog).getByRole('button', { name: 'Create exception' }),
  );

  return {
    link: await screen.findByRole('link', {
      name: 'Review the existing exception',
    }),
    onClose,
    route,
  };
}

describe('the link to the exception that overlaps', () => {
  it('takes the place of the creation dialog’s entry with the dialog that ends the exception', async () => {
    const { link, onClose, route } = await sendOverlapping([TAB, CREATE]);

    await userEvent.click(link);

    await waitFor(() => expect(route.at()).toBe(REVOKE));
    expect(route.navigations).toEqual([{ action: 'REPLACE', to: REVOKE }]);
    // The tab is below it, once; the creation dialog is in no entry.
    expect(route.entries()).toEqual([TAB, REVOKE]);
    // The link hands over by itself: the close of the route is not called.
    expect(onClose).not.toHaveBeenCalled();
  });

  it('takes the place of the creation dialog’s only entry when it was opened by its address', async () => {
    const { link, route } = await sendOverlapping([CREATE]);

    await userEvent.click(link);

    await waitFor(() => expect(route.at()).toBe(REVOKE));
    expect(route.entries()).toEqual([REVOKE]);
  });

  it('leaves the dialog alone when it is followed with ctrl held, which opens a tab', async () => {
    const { link, onClose, route } = await sendOverlapping([TAB, CREATE]);
    let leftToBrowser = false;
    // The document stops the click once the page has seen it, since jsdom has no tab to open.
    document.addEventListener(
      'click',
      (event) => {
        leftToBrowser = !event.defaultPrevented;
        event.preventDefault();
      },
      { once: true },
    );

    fireEvent.click(link, { ctrlKey: true });

    expect(leftToBrowser).toBe(true);
    // The click calls no close, which would go back in this tab.
    expect(onClose).not.toHaveBeenCalled();
    expect(route.at()).toBe(CREATE);
    expect(route.navigations).toEqual([]);
  });
});
