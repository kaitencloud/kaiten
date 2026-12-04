import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { testI18n } from '@/__tests__/test-i18n';
import { server } from '@/__tests__/msw-server';
import type { Entitlement } from '@/api-client';
import {
  handleCreateEntitlement,
  handleListEntitlementGroups,
  handleListEntitlements,
} from '@/api-client/msw.gen';
import '@/lib/api/bootstrap';
import { decodePayload, encodePayload } from '@/lib/form-recovery';
import en from '@/lib/i18n/locales/en';
import { EntitlementCreatePage } from '../entitlement-create-page';
import { EntitlementForm } from '../entitlement-form';

const navigate = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
  useNavigate: () => navigate,
  useRouteContext: () => ({}),
  useRouter: () => ({ navigate }),
}));
vi.mock('sonner', () => ({ toast }));

const STORAGE_KEY = 'kaiten:form-recovery';
const OFFER = 'Pick up where you left off?';

let created: unknown[];
let queryClient: QueryClient;

beforeEach(() => {
  testI18n.addResourceBundle(
    'en',
    'translation',
    {
      Common: en.Common,
      Functionals: { FormRecovery: en.Functionals.FormRecovery },
      Pages: { Entitlements: en.Pages.Entitlements },
    },
    true,
    true,
  );
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2026-10-23T10:00:00.000Z'));
  vi.stubEnv('VITE_E2E_BYPASS_AUTH', 'true');
  window.localStorage.clear();
  navigate.mockReset();
  toast.mockReset();
  toast.error.mockReset();
  toast.success.mockReset();
  created = [];
  queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  server.use(
    handleListEntitlementGroups({ body: { hasMore: false, items: [] } }),
    handleCreateEntitlement(async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      created.push(body);

      return HttpResponse.json(
        {
          createdAt: '2026-10-23T10:00:00.000Z',
          description: '',
          id: 'entitlement-1',
          name: body.name,
          slug: 'storage-reads',
          type: 'NUMBER',
          updatedAt: '2026-10-23T10:00:00.000Z',
          ...body,
        },
        { status: 201 },
      );
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const user = () =>
  userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });

/** Lets the debounce of a second elapse, and the promises behind it settle. */
const elapse = (ms = 1_100) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const stored = () => {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  const blob = raw ? (JSON.parse(raw) as Record<string, { data: object }>) : {};

  return Object.values(blob).map(({ data }) => data as Record<string, any>);
};

const page = (onSuccess = vi.fn()) => (
  <QueryClientProvider client={queryClient}>
    <EntitlementCreatePage onCancel={vi.fn()} onSuccess={onSuccess} />
  </QueryClientProvider>
);

const nameField = () => screen.getByLabelText(/^Name/);
const scope = () => screen.getByRole('combobox', { name: /^Limit applies to/ });
const usageSource = () => screen.getByRole('combobox', { name: /^Usage source/ });
const createButton = () => screen.getByRole('button', { name: 'Create Entitlement' });

const source = (slug: string, name: string, extra: Partial<Entitlement> = {}): Entitlement => ({
  aggregationMethod: 'SUM',
  createdAt: '2026-10-01T00:00:00Z',
  description: null,
  id: slug,
  limitScope: 'INSTANCE',
  name,
  slug,
  type: 'NUMBER',
  updatedAt: '2026-10-01T00:00:00Z',
  ...extra,
});

/** The catalogue the sources are picked from: two that can be summed, and one that counts per resource. */
const serveSources = () =>
  server.use(
    handleListEntitlements(() =>
      HttpResponse.json({
        hasMore: false,
        items: [
          source('ai-credits', 'AI Credits'),
          source('firecrawl-credits', 'Firecrawl Credits'),
          source('sources-per-competitor', 'Sources per Competitor', { limitScope: 'RESOURCE' }),
        ],
      }),
    ),
  );

/** Names the two lines of the sources of a combined usage, as a person does it. */
async function pickTheSources(person: ReturnType<typeof user>) {
  for (const [position, name] of [[1, 'AI Credits'], [2, 'Firecrawl Credits']] as const) {
    await person.click(
      within(await screen.findByRole('group', { name: `Source ${position}` })).getByRole('button', {
        name: /^Entitlement/,
      }),
    );
    const list = await screen.findByRole('listbox', { name: 'Search entitlements' });
    // The counter that is kept for each resource is not offered to be summed.
    expect(within(list).queryByRole('option', { name: 'Sources per Competitor' })).not.toBeInTheDocument();
    await person.click(within(list).getByRole('option', { name }));
  }
}

/** From the identity step to a combined usage with its two lines named. */
async function combineTwoSources(person: ReturnType<typeof user>) {
  await person.type(nameField(), 'Credits');
  await person.click(screen.getByRole('button', { name: 'Next' }));
  await person.click(usageSource());
  await person.click(await screen.findByRole('option', { name: 'Combined' }));
  await pickTheSources(person);
}

describe('the creation page of an entitlement, and what it keeps', () => {
  it('offers back a half-filled creation: the values, and the step it was left on', async () => {
    const person = user();
    const first = render(page());
    await person.type(nameField(), 'Storage Reads');
    await person.type(screen.getByLabelText('Description'), 'Reads per period');
    await person.click(screen.getByRole('button', { name: 'Next' }));
    await person.type(screen.getByLabelText('Unit (singular)'), 'read');
    await person.type(screen.getByLabelText('Unit (plural)'), 'reads');
    await elapse();
    first.unmount();

    render(page());

    expect(await screen.findByText(OFFER)).toBeInTheDocument();
    expect(screen.getByText(/step 2 of 2 \(Type configuration\)/)).toBeInTheDocument();
    // Nothing is restored without the click.
    expect(screen.queryByLabelText('Unit (singular)')).not.toBeInTheDocument();

    await person.click(screen.getByRole('button', { name: 'Resume' }));

    expect(screen.queryByText(OFFER)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Unit (singular)')).toHaveValue('read');
    expect(screen.getByLabelText('Unit (plural)')).toHaveValue('reads');
    await person.click(screen.getByRole('button', { name: 'Previous' }));
    expect(nameField()).toHaveValue('Storage Reads');
    expect(screen.getByLabelText('Description')).toHaveValue('Reads per period');
  });

  // A combined creation stores more than a name: where the usage comes from, and the lines of
  // sources with their weights, an array of objects the form has to give back as it was.
  it('offers back a half-filled combined creation: the usage source and the lines of sources', async () => {
    server.use(
      handleListEntitlements(() =>
        HttpResponse.json({ hasMore: false, items: [] }),
      ),
    );
    const person = user();
    const first = render(page());
    await person.type(nameField(), 'Credits');
    await person.click(screen.getByRole('button', { name: 'Next' }));
    await person.click(screen.getByRole('combobox', { name: /^Usage source/ }));
    await person.click(await screen.findByRole('option', { name: 'Combined' }));
    const weight = within(
      await screen.findByRole('group', { name: 'Source 1' }),
    ).getByLabelText('Weight');
    await person.clear(weight);
    await person.type(weight, '2.5');
    await elapse();
    first.unmount();

    render(page());
    await person.click(await screen.findByRole('button', { name: 'Resume' }));

    expect(
      await screen.findByRole('combobox', { name: /^Usage source/ }),
    ).toHaveTextContent('Combined');
    expect(screen.getAllByRole('group', { name: /^Source \d+$/ })).toHaveLength(2);
    expect(
      within(screen.getByRole('group', { name: 'Source 1' })).getByLabelText(
        'Weight',
      ),
    ).toHaveValue('2.5');
    expect(
      within(screen.getByRole('group', { name: 'Source 2' })).getByLabelText(
        'Weight',
      ),
    ).toHaveValue('1');
  });

  it('starts over on a blank form', async () => {
    const person = user();
    const first = render(page());
    await person.type(nameField(), 'Storage Reads');
    await elapse();
    first.unmount();

    render(page());
    await person.click(await screen.findByRole('button', { name: 'Start over' }));

    expect(screen.queryByText(OFFER)).not.toBeInTheDocument();
    expect(nameField()).toHaveValue('');
  });

  it('sends through the recovery: the creation is not offered again once the API accepted it', async () => {
    const person = user();
    const onSuccess = vi.fn();
    const first = render(page(onSuccess));
    await person.type(nameField(), 'Storage Reads');
    await person.click(screen.getByRole('button', { name: 'Next' }));
    await person.click(screen.getByRole('button', { name: 'Create Entitlement' }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(created).toHaveLength(1);
    first.unmount();
    await elapse(3_000);

    render(page());
    await elapse();

    expect(screen.queryByText(OFFER)).not.toBeInTheDocument();
    expect(stored().map((record) => record.kind)).toEqual(['tombstone']);
  });

  it('keeps the input after a refusal', async () => {
    const person = user();
    server.use(
      handleCreateEntitlement(() =>
        HttpResponse.json(
          { status: 422, title: 'Unprocessable', type: 'about:blank' },
          { status: 422 },
        ),
      ),
    );
    const first = render(page());
    await person.type(nameField(), 'Storage Reads');
    await person.click(screen.getByRole('button', { name: 'Next' }));
    await person.click(screen.getByRole('button', { name: 'Create Entitlement' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    first.unmount();

    render(page());

    expect(await screen.findByText(OFFER)).toBeInTheDocument();
  });

  it('keeps no field out of the storage and no value other than what was typed', async () => {
    const person = user();
    const first = render(page());
    await person.type(nameField(), 'Storage Reads');
    await elapse();
    first.unmount();

    const [entry] = stored();
    expect(entry).toMatchObject({ kind: 'entry', formId: 'entitlements.create' });
    expect(entry!.payload).toBe('[["name","Storage Reads"]]');
  });
});

// One counter for each resource and a combined usage exclude each other: a combined entitlement
// sums counters that apply to the whole instance, so it counts per instance too, and an entitlement
// that counts per resource is none of those counters. The form keeps the two choices apart instead
// of letting the API refuse the pair.
describe('what the limit applies to, and where the usage comes from', () => {
  const COMBINED_UNAVAILABLE = 'Combined (not with one counter per resource)';

  async function openTheTypeStep() {
    const person = user();
    render(page());
    await person.type(nameField(), 'Credits');
    await person.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('combobox', { name: /^Usage source/ });

    return person;
  }

  const chooseScope = async (person: ReturnType<typeof user>, name: string) => {
    await person.click(scope());
    await person.click(await screen.findByRole('option', { name }));
  };

  it('lists Combined with the reason it cannot be chosen while the limit applies to each resource, and does not take it', async () => {
    server.use(
      handleListEntitlements(() => HttpResponse.json({ hasMore: false, items: [] })),
    );
    const person = await openTheTypeStep();
    // Both choices are open to begin with: a calculated usage, and one counter for each instance.
    await person.click(usageSource());
    expect(await screen.findByRole('option', { name: 'Combined' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await person.keyboard('{Escape}');

    await chooseScope(person, 'One counter per resource');
    await person.click(usageSource());

    const combined = await screen.findByRole('option', { name: COMBINED_UNAVAILABLE });
    expect(combined).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('option', { name: 'Calculated' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await person.click(combined);
    expect(usageSource()).toHaveTextContent('Calculated');
    expect(screen.queryByRole('group', { name: /^Source \d+$/ })).not.toBeInTheDocument();
  });

  it('offers Combined again once the limit applies to the instance', async () => {
    server.use(
      handleListEntitlements(() => HttpResponse.json({ hasMore: false, items: [] })),
    );
    const person = await openTheTypeStep();
    await chooseScope(person, 'One counter per resource');

    await chooseScope(person, 'One counter per instance');
    await person.click(usageSource());

    expect(await screen.findByRole('option', { name: 'Combined' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.queryByRole('option', { name: COMBINED_UNAVAILABLE })).not.toBeInTheDocument();
  });

  it('holds the limit at one counter for each instance, locked, once Combined is chosen, and says why', async () => {
    server.use(
      handleListEntitlements(() => HttpResponse.json({ hasMore: false, items: [] })),
    );
    const person = await openTheTypeStep();
    expect(scope()).toBeEnabled();

    await person.click(usageSource());
    await person.click(await screen.findByRole('option', { name: 'Combined' }));

    await waitFor(() => expect(scope()).toBeDisabled());
    expect(scope()).toHaveTextContent('One counter per instance');
    expect(
      screen.getByText(/A combined entitlement sums counters that apply to the whole instance/),
    ).toBeInTheDocument();
    // It cannot be moved: the two choices are not both open.
    await person.click(scope());
    expect(screen.queryByRole('option', { name: 'One counter per resource' })).not.toBeInTheDocument();
  });

  it('unlocks the limit when the usage goes back to Calculated, and keeps the instance until another is chosen', async () => {
    server.use(
      handleListEntitlements(() => HttpResponse.json({ hasMore: false, items: [] })),
    );
    const person = await openTheTypeStep();
    await person.click(usageSource());
    await person.click(await screen.findByRole('option', { name: 'Combined' }));
    await waitFor(() => expect(scope()).toBeDisabled());

    await person.click(usageSource());
    await person.click(await screen.findByRole('option', { name: 'Calculated' }));

    await waitFor(() => expect(scope()).toBeEnabled());
    expect(scope()).toHaveTextContent('One counter per instance');
    await chooseScope(person, 'One counter per resource');
    expect(scope()).toHaveTextContent('One counter per resource');
  });

  it('sends one counter for each instance with the creation of a combined entitlement', async () => {
    serveSources();
    const person = await openTheTypeStep();
    await person.click(usageSource());
    await person.click(await screen.findByRole('option', { name: 'Combined' }));
    await pickTheSources(person);

    await person.click(createButton());

    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({ limitScope: 'INSTANCE', usageSource: 'COMBINED_USAGE' });
  });
});

// An input stored before the two choices were made exclusive may hold a combined usage and a limit that
// applies to each resource: the earlier build let a person choose both. Resuming sets the values with
// `reset`, which the listeners of the form do not hear, so the page is put right by what the recovery
// reconciles, and says that it did.
describe('an input stored when a combined entitlement could count per resource', () => {
  /** What the earlier build stored besides what the person typed: the scope the form now holds apart. */
  const storeAsTheEarlierBuildDid = (entries: [string, unknown][]) => {
    const blob = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as Record<
      string,
      { data: { payload: string }; versionKey: string }
    >;
    const [key] = Object.keys(blob);
    const patch = decodePayload(blob[key].data.payload) as [string, unknown][];
    blob[key].data.payload = encodePayload([...patch, ...entries]);
    blob[key].versionKey = 'stored-by-the-earlier-build';
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(blob));
  };

  async function resumeTheEarlierInput() {
    serveSources();
    const person = user();
    const first = render(page());
    await combineTwoSources(person);
    await elapse();
    first.unmount();
    storeAsTheEarlierBuildDid([['limitScope', 'RESOURCE']]);

    render(page());
    await person.click(await screen.findByRole('button', { name: 'Resume' }));

    return person;
  }

  it('shows one counter for each instance, locked, once resumed, and says that it was reset', async () => {
    await resumeTheEarlierInput();

    expect(await screen.findByRole('combobox', { name: /^Usage source/ })).toHaveTextContent('Combined');
    await waitFor(() => expect(scope()).toHaveTextContent('One counter per instance'));
    expect(scope()).toBeDisabled();
    expect(screen.getByText('Limit applies to was reset: the form changed since.')).toBeInTheDocument();
    // The lines of the sources came back as they were left.
    expect(screen.getAllByRole('group', { name: /^Source \d+$/ })).toHaveLength(2);
  });

  it('sends one counter for each instance with the creation of what was resumed', async () => {
    const person = await resumeTheEarlierInput();
    await waitFor(() => expect(scope()).toHaveTextContent('One counter per instance'));

    await person.click(createButton());

    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({ limitScope: 'INSTANCE', usageSource: 'COMBINED_USAGE' });
  });

  it('keeps one counter for each resource on a calculated entitlement: it is not the pair', async () => {
    serveSources();
    const person = user();
    const first = render(page());
    await person.type(nameField(), 'Sources per competitor');
    await person.click(screen.getByRole('button', { name: 'Next' }));
    await person.click(scope());
    await person.click(await screen.findByRole('option', { name: 'One counter per resource' }));
    await elapse();
    first.unmount();

    render(page());
    await person.click(await screen.findByRole('button', { name: 'Resume' }));

    await waitFor(() => expect(scope()).toHaveTextContent('One counter per resource'));
    expect(scope()).toBeEnabled();
    expect(screen.queryByText(/was reset/)).not.toBeInTheDocument();
  });
});

// The form locks the limit of a combined entitlement at one counter for each instance, so the refusal of
// the API that says so has no field to be shown on, and no control for the person to change to mend it.
describe('a refusal of the API that no field can say', () => {
  it('says above the buttons that a combined entitlement counts per instance, and clears it on the next send', async () => {
    serveSources();
    const answers = [
      () =>
        HttpResponse.json(
          {
            code: 'CreateEntitlement.CombinedLimitScopeMustBeInstance',
            detail: 'The API says it in English',
            status: 422,
            title: 'Unprocessable Entity',
          },
          { status: 422 },
        ),
      () => HttpResponse.json({ detail: 'It went wrong', status: 500, title: 'Error' }, { status: 500 }),
    ];
    server.use(handleCreateEntitlement(() => (answers.shift() ?? answers[0])!()));
    const person = user();
    render(page());
    await combineTwoSources(person);

    await person.click(createButton());

    const alert = await screen.findByTestId('entitlement-refusal');
    expect(alert).toHaveTextContent(en.Pages.Entitlements.Mutation.Form.Refusals.combinedLimitScope);
    // Above the buttons, in words of the console and not in a toast with the English of the API.
    expect(alert.compareDocumentPosition(createButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(toast.error).not.toHaveBeenCalled();

    // The next send clears it, whatever it comes to.
    await person.click(createButton());

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('entitlement-refusal')).not.toBeInTheDocument();
  });

  it('is said on the step that holds the choice and not on the one before', async () => {
    serveSources();
    server.use(
      handleCreateEntitlement(() =>
        HttpResponse.json(
          { code: 'CreateEntitlement.CombinedLimitScopeMustBeInstance', status: 422, title: 'Unprocessable Entity' },
          { status: 422 },
        ),
      ),
    );
    const person = user();
    render(page());
    await combineTwoSources(person);
    await person.click(createButton());
    expect(await screen.findByTestId('entitlement-refusal')).toBeInTheDocument();

    await person.click(screen.getByRole('button', { name: 'Previous' }));

    expect(screen.queryByTestId('entitlement-refusal')).not.toBeInTheDocument();
  });
});

describe('the edit form of an entitlement', () => {
  const entitlement = {
    aggregationMethod: 'SUM',
    createdAt: '2026-03-01T09:00:00.000Z',
    description: 'Track API calls',
    id: 'entitlement-1',
    name: 'API Calls',
    slug: 'api-calls',
    type: 'NUMBER',
    updatedAt: '2026-03-01T09:00:00.000Z',
  } as Entitlement;

  it('reads and writes nothing, whatever is typed', async () => {
    const person = user();
    const edit = render(
      <QueryClientProvider client={queryClient}>
        <EntitlementForm entitlement={entitlement} onCancel={vi.fn()} />
      </QueryClientProvider>,
    );

    await person.clear(screen.getByLabelText('Description'));
    await person.type(screen.getByLabelText('Description'), 'Edited, not sent');
    await elapse(3_000);
    edit.unmount();

    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(screen.queryByText(OFFER)).not.toBeInTheDocument();
  });
});
