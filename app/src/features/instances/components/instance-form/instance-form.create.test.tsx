import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw/http';
import { Suspense } from 'react';
import {
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vite-plus/test';
import { testI18n } from '@/__tests__/test-i18n';
import { server } from '@/__tests__/msw-server';
import type { Instance } from '@/api-client';
import {
  handleCreateInstance,
  handleGetConnectorSettings,
  handlePatchInstance,
} from '@/api-client/msw.gen';
import { useFormRecovery } from '@/functionals/form-recovery';
import { StackedFormDialog } from '@/functionals/stacked-form-dialog';
import en from '@/lib/i18n/locales/en';
import '@/lib/api/bootstrap';
import { getInstanceFormDefaults, InstanceForm } from './instance-form';
import { instanceRecovery } from './instance-recovery';
import { growth, serveInstanceApi } from './__tests__/instance-api-test-support';

const router = vi.hoisted(() => ({
  navigate: vi.fn(),
  queryClient: undefined as unknown,
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

vi.mock('@tanstack/react-router', async (importActual) => ({
  ...(await importActual<typeof import('@tanstack/react-router')>()),
  Link: ({
    children,
    params,
    to,
    ...props
  }: React.ComponentProps<'a'> & {
    params?: Record<string, string>;
    to?: string;
  }) => (
    // What the button hands the link it renders (its role) reaches the anchor, as in the app.
    <a
      {...props}
      href={Object.entries(params ?? {}).reduce(
        (path, [name, value]) => path.replace(`$${name}`, value),
        to ?? '/',
      )}
    >
      {children}
    </a>
  ),
  useRouteContext: () => ({ queryClient: router.queryClient }),
  useRouter: () => ({ navigate: router.navigate }),
}));

/** What the recovery keeps on the device, by lineage: an unsent entry or the tombstone of a send. */
const storedRecords = (): Array<Record<string, unknown>> =>
  Object.values(
    JSON.parse(window.localStorage.getItem('kaiten:form-recovery') ?? '{}') as Record<
      string,
      { data: Record<string, unknown> }
    >,
  ).map(({ data }) => data);

const lockedCustomer = { id: 'customer-1', name: 'Acme Corp' };

/**
 * The creation as the dialog mounts it: the form, with the recovery of the input
 * the dialog opens for the customer, so that what the form sends goes through it.
 */
function Creation({ onSuccess }: { onSuccess: (instance: Instance) => void }) {
  const recovery = useFormRecovery(instanceRecovery, {
    context: `customer:${lockedCustomer.id}`,
    enabled: true,
    pristine: getInstanceFormDefaults(lockedCustomer),
  });

  return (
    <StackedFormDialog
      onOpenChange={() => {}}
      open
      stacked
      title="New Instance"
    >
      <InstanceForm
        key={recovery.sessionKey}
        lockedCustomer={lockedCustomer}
        onSuccess={onSuccess}
        recovery={recovery}
        stackOrientation="bottom-right"
      />
    </StackedFormDialog>
  );
}

/**
 * Goes through the three steps as a person does: the details and, when there is
 * one, the lifecycle stage (which sits on the first step), then the license.
 * Stops on the last step, before Create.
 */
async function fillSteps(
  user: ReturnType<typeof userEvent.setup>,
  stage?: string,
) {
  await user.type(await screen.findByLabelText(/^Name/), 'Acme Europe');
  await user.type(screen.getByLabelText(/^Description/), 'Production in Europe');
  if (stage) {
    await user.click(screen.getByRole('button', { name: /^Lifecycle stage/ }));
    await user.click(await screen.findByRole('option', { name: stage }));
  }
  await user.click(screen.getByRole('button', { name: 'Next' }));

  await user.click(await screen.findByLabelText(/^License/));
  await user.click(await screen.findByRole('option', { name: 'Growth v2026.2' }));
  await user.click(screen.getAllByRole('button', { name: 'Next' }).at(-1)!);
}

const create = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Create Instance' }));

describe('creating an instance', () => {
  let api: ReturnType<typeof serveInstanceApi>;
  let onSuccess: Mock<(instance: Instance) => void>;

  beforeEach(() => {
    window.localStorage.clear();
    vi.stubEnv('VITE_E2E_BYPASS_AUTH', 'true');
    testI18n.addResourceBundle('en', 'translation', en, true, true);
    router.navigate.mockReset();
    toast.error.mockReset();
    toast.success.mockReset();
    router.queryClient = new QueryClient({
      defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
    });
    api = serveInstanceApi();
    server.use(
      // No CRM connector is set up, so the sync watcher the creation starts ends there.
      handleGetConnectorSettings(() =>
        HttpResponse.json(
          { detail: 'No settings', status: 404 },
          { status: 404 },
        ),
      ),
      handleCreateInstance(async ({ request }) => {
        api.writes.push({ op: 'create', body: await request.json() });
        return HttpResponse.json(
          { integrations: {}, slug: 'acme-europe' },
          { status: 201 },
        );
      }),
    );
    onSuccess = vi.fn<(instance: Instance) => void>();
  });

  const mount = () => {
    render(
      <QueryClientProvider client={router.queryClient as QueryClient}>
        <Suspense fallback={null}>
          <Creation onSuccess={onSuccess} />
        </Suspense>
      </QueryClientProvider>,
    );
  };

  it('creates the instance, then sets its lifecycle stage, and confirms once both are saved', async () => {
    const user = userEvent.setup();
    mount();
    await fillSteps(user, 'Trial');
    await create(user);

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(api.writes).toEqual([
      {
        op: 'create',
        body: expect.objectContaining({
          customerId: 'customer-1',
          licenseId: growth.id,
          name: 'Acme Europe',
          slug: 'acme-europe',
        }),
      },
      {
        op: 'patch',
        instanceSlug: 'acme-europe',
        body: { lifecycleStage: 'TRIAL' },
      },
    ]);
    // The stage is not part of the creation body: the PATCH carries it.
    expect(api.writes[0]).not.toHaveProperty('body.lifecycleStage');
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
    expect(storedRecords()[0]).toMatchObject({
      created: { id: 'acme-europe' },
      followUp: false,
      kind: 'tombstone',
      reason: 'sent',
    });
  });

  it('creates one instance for two submits of the same task', async () => {
    let answer: () => void = () => {};
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      handleCreateInstance(async ({ request }) => {
        api.writes.push({ op: 'create', body: await request.json() });
        await answered;

        return HttpResponse.json(
          { integrations: {}, slug: 'acme-europe' },
          { status: 201 },
        );
      }),
    );
    const user = userEvent.setup();
    mount();
    await fillSteps(user);
    const button = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Create Instance',
    });
    await waitFor(() => expect(button).toBeEnabled());
    const form = button.form!;

    // Both before anything is painted: the button cannot have been disabled yet.
    act(() => {
      for (let press = 0; press < 2; press += 1) {
        form.dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true }),
        );
      }
    });
    await waitFor(() => expect(api.writes).not.toHaveLength(0));
    // Time for a second request to reach the server before the first is answered.
    await act(() => new Promise((done) => setTimeout(done, 50)));
    answer();

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(api.writes.map(({ op }) => op)).toEqual(['create']);
  });

  it('keeps the form and says the stage failed when the PATCH is refused after the instance was created', async () => {
    server.use(
      handlePatchInstance(async ({ params, request }) => {
        api.writes.push({
          op: 'patch',
          instanceSlug: params.instanceSlug,
          body: await request.json(),
        });
        return HttpResponse.json(
          { detail: 'The stage could not be saved', status: 500 },
          { status: 500 },
        );
      }),
    );
    const user = userEvent.setup();
    mount();
    await fillSteps(user, 'Trial');
    await create(user);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('The stage could not be saved'),
    );
    expect(api.writes.map(({ op }) => op)).toEqual(['create', 'patch']);
    // The instance exists but is not whole: nothing says it is done.
    expect(toast.success).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
    // The form stays, with what was typed, and the person is told what happened.
    expect(screen.getByRole('button', { name: 'Create Instance' })).toBeEnabled();
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Acme Europe');
    expect(
      await screen.findByText(/Created, but the next step did not go through/),
    ).toBeInTheDocument();
    // What is kept for a later visit says the creation went through, and that its
    // next request is still owed.
    expect(storedRecords()).toEqual([
      expect.objectContaining({
        created: { id: 'acme-europe', label: 'acme-europe' },
        followUp: true,
        kind: 'tombstone',
        reason: 'sent',
      }),
    ]);
  });

  it('does not create the instance a second time when the form is sent again after a failed PATCH', async () => {
    let patches = 0;
    server.use(
      handlePatchInstance(async ({ params, request }) => {
        patches += 1;
        api.writes.push({
          op: 'patch',
          instanceSlug: params.instanceSlug,
          body: await request.json(),
        });
        return patches === 1
          ? HttpResponse.json(
              { detail: 'The stage could not be saved', status: 500 },
              { status: 500 },
            )
          : new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    mount();
    await fillSteps(user, 'Trial');
    await create(user);
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));

    await create(user);
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));

    expect(api.writes.map(({ op }) => op)).toEqual(['create', 'patch', 'patch']);
    expect(onSuccess).toHaveBeenCalledWith(
      expect.objectContaining({ slug: 'acme-europe' }),
    );
  });

  it('sends nothing more, and ends the follow-up the creation owed, when the stage is emptied before sending again after a refused PATCH', async () => {
    server.use(
      handlePatchInstance(async ({ params, request }) => {
        api.writes.push({
          op: 'patch',
          instanceSlug: params.instanceSlug,
          body: await request.json(),
        });
        return HttpResponse.json(
          { detail: 'The stage could not be saved', status: 500 },
          { status: 500 },
        );
      }),
    );
    const user = userEvent.setup();
    mount();
    await fillSteps(user, 'Trial');
    await create(user);
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByText(/Created, but the next step did not go through/),
    ).toBeInTheDocument();
    expect(storedRecords()).toEqual([
      expect.objectContaining({ followUp: true, kind: 'tombstone' }),
    ]);

    // The person gives the stage up: back to the first step, where it is, to empty it.
    await user.click(screen.getAllByRole('button', { name: 'Previous' }).at(-1)!);
    await user.click(screen.getAllByRole('button', { name: 'Previous' }).at(0)!);
    await user.click(screen.getByRole('button', { name: /^Lifecycle stage/ }));
    await user.click(
      await screen.findByRole('option', { name: 'No lifecycle stage' }),
    );
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getAllByRole('button', { name: 'Next' }).at(-1)!);
    await create(user);

    // Nothing is left to send: the instance exists, and no stage is asked for.
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(onSuccess).toHaveBeenCalledWith(
      expect.objectContaining({ slug: 'acme-europe' }),
    );
    expect(api.writes.map(({ op }) => op)).toEqual(['create', 'patch']);
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledTimes(1);
    // What is kept no longer owes a next request, and the notice about it is gone.
    await waitFor(() =>
      expect(
        screen.queryByText(/Created, but the next step did not go through/),
      ).not.toBeInTheDocument(),
    );
    expect(storedRecords()).toEqual([
      expect.objectContaining({
        created: { id: 'acme-europe', label: 'acme-europe' },
        followUp: false,
        kind: 'tombstone',
        reason: 'sent',
      }),
    ]);
  });

  it('leads a later visit to the instance a refused stage left without it, since the form that sent it is gone', async () => {
    server.use(
      handlePatchInstance(async ({ params, request }) => {
        api.writes.push({
          op: 'patch',
          instanceSlug: params.instanceSlug,
          body: await request.json(),
        });
        return HttpResponse.json(
          { detail: 'The stage could not be saved', status: 500 },
          { status: 500 },
        );
      }),
    );
    const user = userEvent.setup();
    mount();
    await fillSteps(user, 'Trial');
    await create(user);
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));

    // The page is lost: the instance the form kept in memory goes with it, and the next
    // visit opens a blank form that can no longer finish the stage by sending again.
    cleanup();
    mount();

    expect(
      await screen.findByText('Sending “acme-europe” did not finish.'),
    ).toBeInTheDocument();
    expect(await screen.findByLabelText(/^Name/)).toHaveValue('');
    // What it can do is lead to the instance, which exists and whose stage can be set.
    expect(
      screen.getByRole('link', { name: 'Open the instance' }),
    ).toHaveAttribute('href', '/customers/instances/acme-europe');
    expect(api.writes.map(({ op }) => op)).toEqual(['create', 'patch']);
  });

  it('offers the list as a link, not a button, to a visit that finds a send with no answer', async () => {
    let answer: () => void = () => {};
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      handleCreateInstance(async () => {
        await answered;

        return HttpResponse.json({ integrations: {}, slug: 'acme-europe' }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    mount();
    await fillSteps(user);
    await create(user);
    await waitFor(() =>
      expect(storedRecords()).toEqual([
        expect.objectContaining({ kind: 'entry', status: 'submitting' }),
      ]),
    );

    // The page is lost while the request is out: the next visit cannot tell whether it went through.
    cleanup();
    mount();

    expect(
      await screen.findByText('Your last submission may have gone through'),
    ).toBeInTheDocument();
    // It leads to the list, where the instance would show: a link for a screen reader, as it is in the page.
    expect(
      screen.getByRole('link', { name: 'View the list' }),
    ).toHaveAttribute('href', '/customers/instances');
    expect(screen.queryByRole('button', { name: 'View the list' })).not.toBeInTheDocument();
    answer();
  });

  it.each([
    [409, 'Instance "acme-europe" already exists'],
    [422, 'The license "growth" is archived'],
  ])(
    'keeps the form and says what the API said when the creation is refused with %i',
    async (status, detail) => {
      server.use(
        handleCreateInstance(async ({ request }) => {
          api.writes.push({ op: 'create', body: await request.json() });
          return HttpResponse.json({ detail, status }, { status });
        }),
      );
      const user = userEvent.setup();
      mount();
      await fillSteps(user, 'Trial');
      await create(user);

      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(detail));
      // Nothing was created, so no stage is sent for an instance that does not exist.
      expect(api.writes.map(({ op }) => op)).toEqual(['create']);
      expect(toast.success).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Create Instance' })).toBeEnabled();
      expect(screen.getByLabelText(/^Name/)).toHaveValue('Acme Europe');
      // A refusal is an answer: the input stays on the device, to be sent again.
      expect(storedRecords()).toEqual([
        expect.objectContaining({ kind: 'entry' }),
      ]);
    },
  );
});
