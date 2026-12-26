import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw/http';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type {
  License,
  LicenseFamilyUpdate,
  LicenseFamilyView,
} from '@/api-client';
import {
  handleGetBillingCapabilities,
  handleListLicenseFamilies,
  handleUpdateLicenseFamily,
} from '@/api-client/msw.gen';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import {
  createLoadedPageClient,
  refusal,
  renderWithClient,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { billingCapabilitiesProfiles } from '../../../../../e2e/app/_support/model/billing-capabilities';
import {
  licenseFamiliesQueryOptions,
  licensesWithInstancesQueryOptions,
} from '../../queries';
import { LicenseFamilySettingsDialog } from '../family-settings';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

useBillingTexts();

const version = (slug: string, name: string, pricingType: 'FREE' | 'PAID') =>
  ({
    createdAt: '2026-06-11T12:00:00Z',
    familyId: `family-${slug}`,
    id: `license-${slug}`,
    isDefault: true,
    lifecycleState: 'PUBLISHED',
    name,
    nbInstances: 0,
    pricingType,
    slug,
    type: pricingType === 'FREE' ? 'COMMUNITY' : 'PAID',
    updatedAt: '2026-06-11T12:00:00Z',
    version: '1',
  }) as License & { nbInstances: number };

const family = (
  slug: string,
  overrides: Partial<LicenseFamilyView> = {},
): LicenseFamilyView =>
  ({
    createdAt: '2026-06-11T12:00:00Z',
    fallbackLicenseFamilySlug: null,
    id: `family-${slug}`,
    isPublic: false,
    slug,
    trialEndWithoutPaymentMethod: 'CANCEL',
    trialReminderDays: 3,
    updatedAt: '2026-06-11T12:00:00Z',
    versionCount: 1,
    ...overrides,
  }) as LicenseFamilyView;

const licenses = [
  version('pro', 'Pro', 'PAID'),
  version('community', 'Community', 'FREE'),
  version('basic', 'Basic', 'FREE'),
];

let families: LicenseFamilyView[];
let updates: Array<{ body: LicenseFamilyUpdate; familySlug: string }>;

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
  families = [family('pro'), family('community'), family('basic')];
  updates = [];
  server.use(
    handleGetBillingCapabilities({ body: billingCapabilitiesProfiles.stack() }),
    // What a save refreshes afterwards.
    handleListLicenseFamilies(() =>
      HttpResponse.json({ hasMore: false, items: families }),
    ),
    handleUpdateLicenseFamily(async ({ params, request }) => {
      const body = (await request.json()) as LicenseFamilyUpdate;
      updates.push({ body, familySlug: String(params.familySlug) });

      return HttpResponse.json(families[0]);
    }),
  );
});

const renderDialog = (familySlug = 'pro') => {
  const onClose = vi.fn();
  const onFamilyMissing = vi.fn();
  const client = createLoadedPageClient();
  // The token says nothing of scopes: every action is offered.
  client.setQueryData(grantedScopesQueryKey, null);
  // What the route loads before the dialog is drawn.
  client.setQueryData(licenseFamiliesQueryOptions.queryKey, {
    hasMore: false,
    items: families,
  });
  client.setQueryData(licensesWithInstancesQueryOptions.queryKey, licenses);
  const view = renderWithClient(
    <LicenseFamilySettingsDialog
      familySlug={familySlug}
      onClose={onClose}
      onFamilyMissing={onFamilyMissing}
    />,
    client,
  );

  return { ...view, onClose, onFamilyMissing };
};

const reminder = () => screen.findByLabelText(/^Trial reminder/);
const save = () => screen.findByRole('button', { name: 'Save settings' });

describe('the settings of a family of licenses', () => {
  it('opens on what the family has, and names the family', async () => {
    families[0] = family('pro', {
      fallbackLicenseFamilySlug: 'community',
      trialEndWithoutPaymentMethod: 'CONVERT',
      trialReminderDays: 7,
    });
    renderDialog();

    expect(await reminder()).toHaveValue('7');
    expect(
      screen.getByRole('combobox', {
        name: /When a subscription ends, fall back to/,
      }),
    ).toHaveTextContent('Community');
    expect(
      screen.getByRole('combobox', { name: /A trial that ends without/ }),
    ).toHaveTextContent('Convert it to an active subscription');
    expect(
      screen.getByText(/How Pro behaves when a subscription to it ends/),
    ).toBeInTheDocument();
  });

  it('sends the setting that was changed and nothing else, then closes', async () => {
    const { onClose } = renderDialog();
    const days = await reminder();

    await userEvent.clear(days);
    await userEvent.type(days, '10');
    await userEvent.click(await save());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(updates).toEqual([
      { body: { trialReminderDays: 10 }, familySlug: 'pro' },
    ]);
    expect(toast.success).toHaveBeenCalledWith('The license settings were saved');
  });

  it('holds a reminder out of range, in the words of the form, and sends nothing', async () => {
    renderDialog();
    const days = await reminder();

    await userEvent.clear(days);
    await userEvent.type(days, '45');
    await userEvent.tab();

    expect(
      await screen.findByText('Enter a whole number of days from 1 to 30'),
    ).toBeInTheDocument();
    expect(await save()).toBeDisabled();
    expect(updates).toHaveLength(0);
  });

  it('shows a refusal on the field it names in the words of the console, and keeps what was typed', async () => {
    const { onClose } = renderDialog();
    server.use(
      handleUpdateLicenseFamily(() =>
        refusal(422, {
          code: 'UpdateLicenseFamily.InvalidTrialReminderDays',
          detail: 'trialReminderDays is between 1 and 30',
        }),
      ),
    );
    const days = await reminder();

    await userEvent.clear(days);
    await userEvent.type(days, '12');
    await userEvent.click(await save());

    expect(
      await screen.findByText('Enter a whole number of days from 1 to 30'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('trialReminderDays is between 1 and 30'),
    ).not.toBeInTheDocument();
    expect(days).toHaveValue('12');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not ask for required fields after a refusal, since none is empty', async () => {
    renderDialog();
    server.use(
      handleUpdateLicenseFamily(() =>
        refusal(422, {
          code: 'UpdateLicenseFamily.InvalidFallback',
          detail: 'fallbackLicenseFamilySlug names another FREE family',
        }),
      ),
    );
    const days = await reminder();

    await userEvent.clear(days);
    await userEvent.type(days, '12');
    await userEvent.click(await save());

    expect(
      await screen.findByText(
        'Choose another license whose every version is free, or no fallback.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Fill in the required fields')).toBeNull();
  });

  it('says any other refusal above the buttons, and gives it the focus', async () => {
    const { onClose } = renderDialog();
    server.use(
      handleUpdateLicenseFamily(() =>
        refusal(404, {
          code: 'UpdateLicenseFamily.NotFound',
          detail: 'license family "pro" not found',
        }),
      ),
    );
    const days = await reminder();

    await userEvent.clear(days);
    await userEvent.type(days, '12');
    await userEvent.click(await save());

    expect(
      await screen.findByText('license family "pro" not found'),
    ).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveFocus());
  });

  it.each([
    ['one press', 1],
    ['two presses made in the same task', 2],
  ])('offers Retry on a refusal that changed nothing, and sends the change once more on %s', async (_, presses) => {
    const { client, onClose } = renderDialog();
    let calls = 0;
    server.use(
      handleUpdateLicenseFamily(async ({ params, request }) => {
        updates.push({
          body: (await request.json()) as LicenseFamilyUpdate,
          familySlug: String(params.familySlug),
        });

        return ++calls === 1
          ? refusal(503, { detail: 'the service is unavailable' })
          : HttpResponse.json(families[0]);
      }),
    );
    const days = await reminder();
    await userEvent.clear(days);
    await userEvent.type(days, '12');
    await userEvent.click(await save());

    const alert = await screen.findByRole('alert');
    const retry = within(alert).getByRole('button', { name: 'Retry' });
    act(() => {
      for (let press = 0; press < presses; press += 1) retry.click();
    });

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    await waitFor(() => expect(client.isMutating()).toBe(0));
    expect(updates).toEqual([
      { body: { trialReminderDays: 12 }, familySlug: 'pro' },
      { body: { trialReminderDays: 12 }, familySlug: 'pro' },
    ]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('puts the focus on the field that the answer to a Retry is about', async () => {
    renderDialog();
    let calls = 0;
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      handleUpdateLicenseFamily(async () => {
        if (++calls === 1) {
          return refusal(503, { detail: 'the service is unavailable' });
        }
        await held;

        return refusal(422, {
          code: 'UpdateLicenseFamily.InvalidTrialReminderDays',
          detail: 'trialReminderDays is between 1 and 30',
        });
      }),
    );
    const days = await reminder();
    await userEvent.clear(days);
    await userEvent.type(days, '12');
    await userEvent.click(await save());

    const alert = await screen.findByRole('alert');
    const sent = await save();
    await waitFor(() => expect(sent).toBeEnabled());
    // What follows a refusal with the focus runs one frame later: a person reads before pressing.
    await act(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => resolve());
        }),
    );
    await userEvent.click(within(alert).getByRole('button', { name: 'Retry' }));

    const button = await save();
    await waitFor(() => expect(button).toBeDisabled());
    // A browser takes the focus off a button that is natively disabled, jsdom does not.
    act(() => button.blur());
    answer();

    await waitFor(() => expect(days).toHaveFocus());
    expect(days).toHaveAttribute('aria-invalid', 'true');
    expect(calls).toBe(2);
  });

  it('warns that a public family with a paid version and no fallback cannot be sold anonymously, until a fallback is chosen', async () => {
    families[0] = family('pro', { isPublic: true });
    renderDialog();
    await reminder();

    expect(
      await screen.findByTestId('license-family-fallback-warning'),
    ).toHaveTextContent('anonymous checkout with an amount due today');
    // Under the select it is about: it points at it, not at the settings the person is in.
    const warning = screen.getByTestId('license-family-fallback-warning');
    expect(warning).toHaveTextContent('in the field above');
    expect(warning).not.toHaveTextContent('in the settings of the license');
    expect(warning).not.toHaveTextContent('FallbackRequired');

    await userEvent.click(
      screen.getByRole('combobox', {
        name: /When a subscription ends, fall back to/,
      }),
    );
    await userEvent.click(await screen.findByRole('option', { name: 'Community' }));

    await waitFor(() =>
      expect(
        screen.queryByTestId('license-family-fallback-warning'),
      ).not.toBeInTheDocument(),
    );
  });

  it('does not warn about a family that is private', async () => {
    renderDialog();
    await reminder();

    expect(
      screen.queryByTestId('license-family-fallback-warning'),
    ).not.toBeInTheDocument();
  });

  it('does not warn about a public family that has a fallback', async () => {
    families[0] = family('pro', {
      fallbackLicenseFamilySlug: 'community',
      isPublic: true,
    });
    renderDialog();
    await reminder();

    expect(
      screen.queryByTestId('license-family-fallback-warning'),
    ).not.toBeInTheDocument();
  });

  it('drops a family the lists do not know, once, and does not close as a person does', async () => {
    const { onClose, onFamilyMissing, rerender } = renderDialog('nothing-here');

    await waitFor(() => expect(onFamilyMissing).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // The route builds its callbacks at every render: drawn with other ones, nothing is dropped twice.
    const later = vi.fn();
    rerender(
      <LicenseFamilySettingsDialog
        familySlug="nothing-here"
        onClose={vi.fn()}
        onFamilyMissing={later}
      />,
    );

    expect(onFamilyMissing).toHaveBeenCalledTimes(1);
    expect(later).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('drops a family that leaves the lists through the latest callback the route gave it, once', async () => {
    const { client, onFamilyMissing, rerender } = renderDialog();
    await reminder();
    // The route builds its callbacks at every render: the dialog calls the latest one.
    const later = vi.fn();
    rerender(
      <LicenseFamilySettingsDialog
        familySlug="pro"
        onClose={vi.fn()}
        onFamilyMissing={later}
      />,
    );

    // The family is gone from the lists, as when another session deleted it.
    act(() => {
      client.setQueryData(licenseFamiliesQueryOptions.queryKey, {
        hasMore: false,
        items: families.filter((candidate) => candidate.slug !== 'pro'),
      });
    });

    await waitFor(() => expect(later).toHaveBeenCalledTimes(1));
    expect(onFamilyMissing).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is not there where billing is off', async () => {
    server.use(
      handleGetBillingCapabilities({
        body: billingCapabilitiesProfiles.disabled(),
      }),
    );
    renderDialog();

    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(screen.queryByLabelText(/^Trial reminder/)).not.toBeInTheDocument();
  });
});
