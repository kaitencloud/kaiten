import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { CanceledSubscription, StartedSubscription } from '@/api-client';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  createTestClient,
  invoiceRow,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { buildPrice } from '../../../../../../../../e2e/app/_support/fixtures/build-pricing';
import { buildSubscription } from '../../../../../../../../e2e/app/_support/fixtures/build-subscription';
import { RedeemVoucherOutcome } from '../vouchers/redeem-voucher-outcome';
import { CanceledState } from '../cancel/canceled-state';
import { SubscribedState } from '../subscribe/subscribed-state';
import { INSTANCE, subscription } from './lifecycle-fixtures';
import {
  BOOST_REDEMPTION,
  upcoming,
} from '../vouchers/__tests__/vouchers-fixtures';

// Three dialogs of the Billing tab do not leave when they write: they turn into a view of what
// was done, which a Close button leaves. A link of such a view that leads elsewhere takes the
// place of the dialog's entry, so that Back from where it leads returns to where the dialog was
// opened from and not to the form of a write that is done with. The router's own link does it
// and leaves a click that opens a tab alone.

vi.mock('../../../instance-detail-context', () => ({
  useInstanceDetail: () => ({ instance: INSTANCE }),
}));

useBillingTexts();

const TAB = '/customers/instances/globex-production/billing';
const SUBSCRIBE = `${TAB}/subscribe`;
const CANCEL = `${TAB}/cancel`;
const PAGES = [TAB, '/invoices/$invoiceId'];

const started = {
  ...buildSubscription({
    anchorAt: '2027-03-15T10:00:00.000Z',
    basePrice: buildPrice({
      billingPeriod: 'MONTHLY',
      displayLabel: 'Business, monthly',
      id: 'price-monthly',
      isDefault: true,
      unitAmountDecimal: '9900',
    }),
    instanceSlug: 'globex-production',
  }),
  activationInvoice: { currency: 'USD', id: 'inv-activation', total: 9900 },
} as StartedSubscription;

const canceled = {
  ...subscription(),
  canceledAt: '2026-10-07T12:00:00.000Z',
  finalInvoice: invoiceRow('inv-final', 'Globex', { kind: 'FINAL', total: 4200 }),
  status: 'CANCELED',
} as CanceledSubscription;

function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={createTestClient()}>
      <TooltipProvider>{children}</TooltipProvider>
    </QueryClientProvider>
  );
}

/**
 * Clicks a link with ctrl held, which a browser answers with a tab of its own, and says whether the
 * click was left to the browser. The document stops the click once the page has seen it, since
 * jsdom has no tab to open.
 */
function ctrlClick(link: HTMLElement) {
  let leftToBrowser = false;
  document.addEventListener(
    'click',
    (event) => {
      leftToBrowser = !event.defaultPrevented;
      event.preventDefault();
    },
    { once: true },
  );
  fireEvent.click(link, { ctrlKey: true });

  return leftToBrowser;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the view of a subscription that started', () => {
  const view = (onClose: () => void) => (
    <Providers>
      <SubscribedState onClose={onClose} started={started} />
    </Providers>
  );

  it('takes the place of the dialog’s entry with the invoice of the first period when its link is followed', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(view(onClose), {
      entries: [TAB, SUBSCRIBE],
      routes: PAGES,
    });

    await user.click(await screen.findByRole('link', { name: 'View the invoice' }));

    await waitFor(() => expect(route.at()).toBe('/invoices/inv-activation'));
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: '/invoices/inv-activation' },
    ]);
    // The tab is below it, once; the subscription dialog is in no entry.
    expect(route.entries()).toEqual([TAB, '/invoices/inv-activation']);
    // The link leaves the dialog by itself: the close of the route is not called.
    expect(onClose).not.toHaveBeenCalled();
  });

  it('leaves the dialog alone when its link is followed with ctrl held, which opens a tab', async () => {
    const onClose = vi.fn();
    const route = await renderWithRouteHistory(view(onClose), {
      entries: [TAB, SUBSCRIBE],
      routes: PAGES,
    });

    const leftToBrowser = ctrlClick(
      await screen.findByRole('link', { name: 'View the invoice' }),
    );

    expect(leftToBrowser).toBe(true);
    // The click calls no close, which would go back in this tab.
    expect(onClose).not.toHaveBeenCalled();
    expect(route.at()).toBe(SUBSCRIBE);
    expect(route.navigations).toEqual([]);
  });
});

describe('the view of a subscription that was canceled', () => {
  const view = (onClose: () => void) => (
    <Providers>
      <CanceledState
        onClose={onClose}
        outcome={{
          canceled,
          followUps: { addons: null, endLicenseDate: null },
          kind: 'IMMEDIATE',
        }}
      />
    </Providers>
  );

  it('takes the place of the dialog’s entry with the final invoice when its link is followed', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(view(onClose), {
      entries: [TAB, CANCEL],
      routes: PAGES,
    });

    await user.click(await screen.findByRole('link', { name: 'View the invoice' }));

    await waitFor(() => expect(route.at()).toBe('/invoices/inv-final'));
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: '/invoices/inv-final' },
    ]);
    expect(route.entries()).toEqual([TAB, '/invoices/inv-final']);
    // The link leaves the dialog by itself: the close of the route is not called.
    expect(onClose).not.toHaveBeenCalled();
  });

  it('leaves the dialog alone when its link is followed with ctrl held, which opens a tab', async () => {
    const onClose = vi.fn();
    const route = await renderWithRouteHistory(view(onClose), {
      entries: [TAB, CANCEL],
      routes: PAGES,
    });

    const leftToBrowser = ctrlClick(
      await screen.findByRole('link', { name: 'View the invoice' }),
    );

    expect(leftToBrowser).toBe(true);
    // The click calls no close, which would go back in this tab.
    expect(onClose).not.toHaveBeenCalled();
    expect(route.at()).toBe(CANCEL);
    expect(route.navigations).toEqual([]);
  });
});

describe('the view of a voucher that was redeemed', () => {
  it('holds no link: what was done is read in the dialog and the Close button leaves it', async () => {
    await renderWithRouteHistory(
      <Providers>
        <RedeemVoucherOutcome
          entitlements={[{ name: 'Storage', slug: 'storage-gb' }]}
          outcome={{
            changes: [],
            invoice: { after: upcoming(9_000, 1_000), before: upcoming(10_000) },
            redemption: BOOST_REDEMPTION,
          }}
        />
      </Providers>,
      { entries: [TAB, `${TAB}/redeem-voucher`], routes: PAGES },
    );

    const outcome = await screen.findByTestId('redeem-outcome');

    expect(within(outcome).queryAllByRole('link')).toEqual([]);
  });
});
