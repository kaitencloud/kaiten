import { act, screen, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import {
  handleCreateLicensePrice,
  handleGetLicense,
  handleListLicensePrices,
} from '@/api-client/msw.gen';
import {
  renderWithClient,
  sessionToken,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { buildLicense, buildPrice } from '../../../../../../e2e/app/_support/fixtures';
import { PriceCopyBanner } from '../price-copy-banner';

const getAuthToken = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

useBillingTexts();

const SOURCE = buildLicense({
  description: 'What a team starts on',
  id: 'license-pro-v3',
  name: 'Pro',
  slug: 'pro-v3',
  type: 'PAID',
});
const PRICE = buildPrice({
  displayLabel: 'Pro, monthly',
  id: 'price-source',
  unitAmountDecimal: '2900',
});

beforeEach(() => {
  getAuthToken.mockResolvedValue(
    sessionToken(['read:billing', 'read:licenses', 'write:licenses']),
  );
  server.use(
    handleGetLicense({ body: SOURCE }),
    handleListLicensePrices({ body: [PRICE] }),
  );
});

const renderBanner = (onDone = vi.fn()) =>
  renderWithClient(
    <PriceCopyBanner
      copyFrom="pro-v3"
      entitlementBySlug={new Map()}
      licenseSlug="pro-v4"
      onDone={onDone}
      prices={[]}
    />,
  );

const resume = () => screen.findByRole('button', { name: 'Resume the copy' });

describe('the banner of an unfinished copy of prices', () => {
  it('is drawn once the version it copies from has been read', async () => {
    // Nothing is in the cache: the first render has nothing to show.
    const { container } = renderBanner();
    expect(container).toBeEmptyDOMElement();

    expect(await resume()).toBeInTheDocument();
    expect(screen.getByText('Pro, monthly')).toBeInTheDocument();
  });

  it('copies what is left once for two presses in the same task', async () => {
    let answer!: () => void;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    let requests = 0;
    server.use(
      handleCreateLicensePrice(async () => {
        requests += 1;
        await held;

        return HttpResponse.json(PRICE, { status: 201 });
      }),
    );
    const onDone = vi.fn();
    renderBanner(onDone);
    const button = await resume();

    act(() => {
      button.click();
      button.click();
    });

    await waitFor(() => expect(button).toBeDisabled());
    answer();
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(requests).toBe(1);
  });
});
