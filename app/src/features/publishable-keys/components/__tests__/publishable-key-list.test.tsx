import { screen, waitFor, within } from '@testing-library/react';
import { Suspense } from 'react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  createLoadedPageClient,
  renderWithClient,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { TEST_ZONES, useTimeZone } from '@/test-fixtures/time-zone';
import { buildPublishableKey } from '../../../../../e2e/app/_support/fixtures';
import { publishableKeysQueryOptions } from '../../queries';
import { PublishableKeysPageContent } from '..';
import {
  LEGACY,
  PRICING,
  READ_ONLY_SCOPES,
  serveKeys,
  sessionWith,
} from './publishable-key-test-support';

const getAuthToken = vi.hoisted(() => vi.fn());
const navigate = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));
vi.mock('@tanstack/react-router', async () =>
  (await import('./publishable-key-test-support')).createRouterModule(navigate),
);

useBillingTexts();

beforeEach(() => {
  navigate.mockReset();
  getAuthToken.mockResolvedValue(sessionWith());
});

// The page as its route draws it: the keys are loaded first, so the page never suspends, and never
// shows a fallback that React keeps for 300 ms before the list.
const page = async (includeRevoked = false, onChange = vi.fn()) => {
  const client = createLoadedPageClient();
  await client.ensureQueryData(publishableKeysQueryOptions(includeRevoked));

  return renderWithClient(
    <Suspense fallback={null}>
      <PublishableKeysPageContent
        includeRevoked={includeRevoked}
        onIncludeRevokedChange={onChange}
      />
    </Suspense>,
    client,
  );
};

const row = (label: string) =>
  screen.getByRole('row', { name: new RegExp(label) });

describe('the list of publishable keys', () => {
  it('lists the live keys with what tells them apart, and never a key', async () => {
    serveKeys();
    await page();

    expect(await screen.findByRole('row', { name: /pricing/ })).toBeVisible();
    const pricing = row('pricing');
    expect(within(pricing).getByText('…a1B2')).toBeVisible();
    expect(within(pricing).getByText('https://shop.acme.test')).toBeVisible();
    expect(within(pricing).getByText('Live')).toBeVisible();
    expect(within(row('Renderer')).getByText('No browser origin')).toBeVisible();
    expect(within(row('Renderer')).getByText('Never used')).toBeVisible();
    expect(screen.queryByText(/Legacy checkout/)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/pk_/);
  });

  it('marks the live keys that open the anonymous checkout, and no others', async () => {
    const open = buildPublishableKey({
      anonymousCheckout: true,
      createdAt: '2026-09-20T12:00:00Z',
      id: 'pk-checkout',
      keyHint: 'k7Lm',
      label: 'storefront checkout',
    });
    // A revoked key opens nothing, whatever it was set to.
    const revoked = buildPublishableKey({
      anonymousCheckout: true,
      id: 'pk-closed',
      keyHint: 'r1Ev',
      label: 'closed one',
      revokedAt: '2026-08-15T12:00:00Z',
    });
    serveKeys([PRICING, open, revoked, LEGACY]);
    await page(true);

    expect(
      await screen.findByRole('row', { name: /storefront checkout/ }),
    ).toBeVisible();
    const badge = within(row('storefront checkout')).getByTestId(
      'anonymous-checkout-badge',
    );
    expect(badge).toHaveTextContent('Anonymous checkout');
    expect(within(row('storefront checkout')).getByText('Live')).toBeVisible();
    expect(
      within(row('pricing')).queryByTestId('anonymous-checkout-badge'),
    ).not.toBeInTheDocument();
    expect(
      within(row('closed one')).queryByTestId('anonymous-checkout-badge'),
    ).not.toBeInTheDocument();
    expect(within(row('closed one')).getByText('Revoked')).toBeVisible();
    // Neither the secret nor the site key is a column: the list says only that the key opens it.
    expect(document.body.textContent).not.toContain('1x00000000000000000000AA');
  });

  it('says in a few words what a key is for, and leads to the switches that decide what it lists', async () => {
    serveKeys();
    await page();

    const intro = await screen.findByTestId('publishable-keys-intro');
    expect(intro).toHaveTextContent(/Kaiten-Publishable-Key/);
    expect(intro).toHaveTextContent(/GET \/public\/catalog/);
    expect(
      await within(intro).findByRole('link', { name: 'Licenses' }),
    ).toHaveAttribute('href', '/catalog/licenses');
    // Existing catalogue reads remain reachable after grant loss.
    expect(
      await within(intro).findByRole('link', { name: 'Add-ons' }),
    ).toHaveAttribute('href', '/catalog/addons');
  });

  it('asks the API for the revoked keys when the page says so, and shows them as revoked', async () => {
    const requested = serveKeys();
    await page(true);

    expect(await screen.findByText('Legacy checkout')).toBeVisible();
    expect(within(row('Legacy checkout')).getByText('Revoked')).toBeVisible();
    expect(requested).toEqual(['true']);
    // A revoked key can no longer change: it has no action.
    expect(
      within(row('Legacy checkout')).queryByRole('link'),
    ).not.toBeInTheDocument();
    expect(
      within(row('Legacy checkout')).queryByRole('button', { name: /Revoke/ }),
    ).not.toBeInTheDocument();
  });

  it('asks the page to include the revoked keys when the switch is turned on', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    serveKeys();
    await page(false, onChange);

    await user.click(
      await screen.findByRole('switch', { name: 'Include revoked' }),
    );

    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('folds away the origins past the third, and opens them on request', async () => {
    const user = userEvent.setup();
    serveKeys();
    await page();

    const storefront = await screen.findByRole('row', { name: /Storefront/ });
    expect(within(storefront).queryByText('https://asia.store.acme.test')).toBeNull();

    await user.click(
      within(storefront).getByRole('button', { name: 'Show 2 more' }),
    );

    expect(within(storefront).getByText('https://asia.store.acme.test')).toBeVisible();
    expect(
      within(storefront).getByRole('button', { name: 'Show fewer' }),
    ).toHaveAttribute('aria-expanded', 'true');
  });

  it('searches by label, by the end of the key and by origin', async () => {
    const user = userEvent.setup();
    serveKeys();
    await page();
    await screen.findByRole('row', { name: /pricing/ });
    const search = screen.getByRole('textbox');

    await user.type(search, 'c3D4');
    await waitFor(() =>
      expect(screen.queryByRole('row', { name: /pricing/ })).toBeNull(),
    );
    expect(row('Storefront')).toBeVisible();

    await user.clear(search);
    await user.type(search, 'shop.acme');
    await waitFor(() =>
      expect(screen.queryByRole('row', { name: /Storefront/ })).toBeNull(),
    );
    expect(row('pricing')).toBeVisible();
  });

  it('offers to issue a key, to edit one and to revoke one to a session that may write them', async () => {
    serveKeys();
    await page();

    expect(
      await screen.findByRole('link', { name: 'New publishable key' }),
    ).toHaveAttribute('href', '/integrations/publishable-keys/new');
    expect(
      within(row('pricing')).getByRole('link', { name: 'Edit pricing' }),
    ).toHaveAttribute('href', '/integrations/publishable-keys/pk-1/edit');
    expect(
      within(row('pricing')).getByRole('button', { name: 'Revoke pricing' }),
    ).toBeVisible();
  });

  it('offers none of them to a session that may only read the keys', async () => {
    getAuthToken.mockResolvedValue(sessionWith(READ_ONLY_SCOPES));
    serveKeys();
    await page();

    expect(await screen.findByRole('row', { name: /pricing/ })).toBeVisible();
    expect(
      screen.queryByRole('link', { name: 'New publishable key' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Edit/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Revoke/ }),
    ).not.toBeInTheDocument();
  });

  it('says where a key comes from when there is none, with the way to issue one', async () => {
    serveKeys([]);
    await page();

    const empty = await screen.findByTestId('publishable-keys-empty');
    expect(empty).toHaveTextContent('No publishable key yet');
    expect(
      await within(empty).findByRole('link', { name: 'New publishable key' }),
    ).toBeVisible();
  });
});

// The moment of each zone, written in UTC: the day there is another one.
const UTC_INSTANTS = {
  'America/Los_Angeles': 'Oct 7, 2026, 3:30 AM (UTC)',
  'Pacific/Kiritimati': 'Oct 7, 2026, 11:30 PM (UTC)',
};

describe.each(TEST_ZONES)(
  'the dates of a publishable key in $zone',
  ({ zone, utcMoment }) => {
    useTimeZone(zone, utcMoment);

    it('writes the UTC day it was made and the UTC moment it was last used, and says so', async () => {
      serveKeys([
        buildPublishableKey({
          createdAt: utcMoment,
          id: 'pk-dated',
          label: 'pricing',
          lastUsedAt: utcMoment,
        }),
      ]);
      await page();

      const pricing = await screen.findByRole('row', { name: /pricing/ });

      expect(within(pricing).getByText('Oct 7, 2026 (UTC)')).toBeVisible();
      expect(within(pricing).getByText(UTC_INSTANTS[zone])).toBeVisible();
    });
  },
);
