import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  createTestClient,
  renderWithClient,
  sessionToken,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import { FeatureDetailActions } from '../detail/feature-detail-actions';
import { FeatureRowActions } from '../list/feature-row-actions';

const getAuthToken = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));
vi.mock('@tanstack/react-router', async () =>
  (await import('./feature-catalog-test-support')).createRouterModule(),
);

useBillingTexts();

const SAVED_VIEWS = buildFeature({ name: 'Saved views', slug: 'saved-views' });
const DARK_MODE = buildFeature({
  name: 'Dark mode',
  slug: 'dark-mode',
  stage: 'BETA',
});

// The token is not read yet: the scopes stay pending, as they are in the moment before the
// console knows what the session may do.
const tokenNotReadYet = () =>
  getAuthToken.mockReturnValue(
    new Promise<string | undefined>(() => undefined),
  );

beforeEach(() => {
  getAuthToken.mockReset();
});

describe('the controls of a write, while the scopes of the session are being read', () => {
  it.each([SAVED_VIEWS, DARK_MODE])(
    'are not drawn in the header of the page of $name',
    (feature) => {
      tokenNotReadYet();
      renderWithClient(
        <FeatureDetailActions feature={feature} />,
        createTestClient(),
      );

      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.queryByRole('link')).toBeNull();
    },
  );

  it.each([SAVED_VIEWS, DARK_MODE])(
    'are not drawn in the row of $name',
    (feature) => {
      tokenNotReadYet();
      renderWithClient(
        <FeatureRowActions feature={feature} onChangeStage={vi.fn()} />,
        createTestClient(),
      );

      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.queryByRole('link')).toBeNull();
    },
  );

  it('are drawn in the header once the token says the session may write', async () => {
    getAuthToken.mockResolvedValue(sessionToken(['write:features']));
    renderWithClient(
      <FeatureDetailActions feature={DARK_MODE} />,
      createTestClient(),
    );

    expect(screen.queryByRole('button')).toBeNull();
    expect(
      await screen.findByRole('button', { name: 'Change stage' }),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Archive' })).toBeVisible();
  });

  it('are drawn in the row once the token says the session may write', async () => {
    getAuthToken.mockResolvedValue(sessionToken(['write:features']));
    renderWithClient(
      <FeatureRowActions feature={DARK_MODE} onChangeStage={vi.fn()} />,
      createTestClient(),
    );

    expect(screen.queryByRole('button')).toBeNull();
    expect(
      await screen.findByRole('button', { name: 'Change stage of Dark mode' }),
    ).toBeVisible();
  });

  it('are never drawn once the token says the session may only read', async () => {
    getAuthToken.mockResolvedValue(sessionToken(['read:features']));
    const client = createTestClient();
    renderWithClient(<FeatureDetailActions feature={DARK_MODE} />, client);
    await vi.waitFor(() =>
      expect(client.getQueryState(['auth', 'granted-scopes'])?.status).toBe(
        'success',
      ),
    );

    expect(screen.queryByRole('button')).toBeNull();
  });
});
