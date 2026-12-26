import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { encodePayload, FORM_RECOVERY_STORAGE_KEY } from '@/lib/form-recovery';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { VoucherWizardPage } from '../index';
import {
  renderScreen,
  serveReferences,
  sessionWith,
} from './voucher-test-support';

// Alone in its file so that it can fail: if lines were keyed by a count that starts
// with the page, the line added here would take the key of a restored one, but only
// while no other test of the file has made a line.

const getAuthToken = vi.hoisted(() => vi.fn());
const navigate = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@tanstack/react-router', async () =>
  (await import('./voucher-test-support')).createVoucherRouterModule(navigate),
);

useBillingTexts();

beforeEach(() => {
  getAuthToken.mockResolvedValue(sessionWith());
  serveReferences();
});

/**
 * Leaves on the device a boost that was not sent, with two lines of changes keyed
 * `grant-1` and `grant-2`, as a page that counted its lines keyed the first two, for the
 * wizard to offer back.
 */
function leaveUnsentBoost() {
  const line = { booleanValue: false, jsonValue: '{}', modifierValue: '' };
  const grants = [
    { ...line, entitlementSlug: 'tokens', entitlementType: 'NUMBER', key: 'grant-1', modifierType: 'ADD', modifierValue: '111' },
    { ...line, entitlementSlug: 'sso', entitlementType: 'BOOLEAN', key: 'grant-2', modifierType: 'SET' },
  ];
  const lineageId = 'left-unsent';
  const key = `user-1|org-1|vouchers.create||${lineageId}`;
  const now = Date.now();
  const at = (offset: number) => new Date(now + offset).toISOString();
  const data = {
    attempt: 0,
    attemptedAt: null,
    context: '',
    createdAt: at(-60_000),
    envelope: 1,
    expiresAt: at(86_400_000),
    extra: null,
    extraSource: null,
    formId: 'vouchers.create',
    formVersion: 2,
    furthestStepId: 'offer',
    key,
    kind: 'entry',
    labels: {},
    lineageId,
    omittedFilled: [],
    organizationId: 'org-1',
    payload: encodePayload([
      ['grants', grants],
      ['name', 'Left unsent'],
      ['voucherType', 'ENTITLEMENT_BOOST'],
    ]),
    sessionId: 'the-page-before',
    status: 'editing',
    stepId: 'offer',
    stepIds: ['type', 'offer', 'eligibility', 'review'],
    updatedAt: at(-30_000),
    userId: 'user-1',
  };
  window.localStorage.setItem(
    FORM_RECOVERY_STORAGE_KEY,
    JSON.stringify({ [`s:${key}`]: { data, versionKey: 'left-unsent' } }),
  );
}

describe('a line of changes added after a reload', () => {
  afterEach(() => {
    window.localStorage.clear();
    Reflect.deleteProperty(window, 'Clerk');
  });

  it('leaves one row on screen for each line once a restored one is removed', async () => {
    // Who is signed in: unsent input is kept for a person only.
    Object.assign(window, { Clerk: { organization: { id: 'org-1' }, user: { id: 'user-1' } } });
    leaveUnsentBoost();
    renderScreen(<VoucherWizardPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Resume/ }));
    await waitFor(() => expect(screen.getAllByTestId('voucher-grant-row')).toHaveLength(2));

    await userEvent.click(screen.getByRole('button', { name: /Add a change/ }));
    await waitFor(() => expect(screen.getAllByTestId('voucher-grant-row')).toHaveLength(3));
    await userEvent.click(screen.getAllByRole('button', { name: 'Remove change 1' })[0]);

    await waitFor(() => expect(screen.getAllByTestId('voucher-grant-row')).toHaveLength(2));
    expect(screen.queryByDisplayValue('111')).not.toBeInTheDocument();
  });
});
