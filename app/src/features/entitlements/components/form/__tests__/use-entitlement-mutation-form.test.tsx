import { setAiAccessInputsForTest } from '@/test-fixtures/ai-access';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Entitlement } from '@/api-client';
import {
  handleCreateEntitlement,
  handleGetEntitlement,
  handleListEntitlements,
  handleUpdateEntitlement,
} from '@/api-client/msw.gen';
// For its side effect: the REST client then throws an `ApiError`, which carries the
// words of the API's refusal.
import '@/lib/api/bootstrap';
import { useEntitlementMutationForm } from '../use-entitlement-mutation-form';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const navigate = vi.hoisted(() => vi.fn());
const captured = vi.hoisted(() => ({ options: null as never as any }));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), track: vi.fn(), warn: vi.fn() },
}));
vi.mock('@/hooks/form', () => ({
  useAppForm: (options: unknown) => {
    captured.options = options;

    return { handleSubmit: vi.fn() };
  },
}));

const opened = {
  aggregationMethod: 'SUM',
  createdAt: '2026-03-01T09:00:00.000Z',
  description: 'Track API calls',
  displayOrder: 0,
  entitlementGroups: [{ id: 'group-usage', name: 'Usage', slug: 'usage' }],
  icon: 'lucide:zap',
  id: 'entitlement-1',
  name: 'API Calls',
  slug: 'api-calls',
  type: 'NUMBER',
  unitPlural: 'calls',
  unitSingular: 'call',
  updatedAt: '2026-03-01T09:00:00.000Z',
  userFacing: false,
} as Entitlement;

let stored: Entitlement;
let created: unknown[];
let updates: Array<{ body: unknown; entitlementSlug: string }>;
let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  toast.error.mockReset();
  toast.success.mockReset();
  navigate.mockReset();
  stored = opened;
  created = [];
  updates = [];
  server.use(
    handleCreateEntitlement(async ({ request }) => {
      created.push(await request.json());

      return HttpResponse.json({ ...opened, slug: 'created' }, { status: 201 });
    }),
    handleGetEntitlement(() => HttpResponse.json(stored)),
    handleListEntitlements({ body: { hasMore: false, items: [] } }),
    handleUpdateEntitlement(async ({ params, request }) => {
      updates.push({
        body: await request.json(),
        entitlementSlug: params.entitlementSlug,
      });

      return new HttpResponse(null, { status: 204 });
    }),
  );
});

const submit = (changes: Record<string, unknown>) =>
  act(() =>
    captured.options.onSubmit({
      value: { ...captured.options.defaultValues, ...changes },
    }),
  );

describe('the form that edits an entitlement', () => {
  it('sends the fields that were changed on top of the entitlement as the API holds it now', async () => {
    renderHook(() => useEntitlementMutationForm(opened), { wrapper });
    // Another tab changed the icon and put the entitlement in a group.
    stored = {
      ...opened,
      entitlementGroups: [
        { id: 'group-usage', name: 'Usage', slug: 'usage' },
        { id: 'group-billing', name: 'Billing', slug: 'billing' },
      ],
      icon: 'lucide:bolt',
    } as Entitlement;

    await submit({ description: 'Count API calls' });

    expect(updates).toEqual([
      {
        body: expect.objectContaining({
          description: 'Count API calls',
          groupSlugs: ['usage', 'billing'],
          icon: 'lucide:bolt',
          name: 'API Calls',
        }),
        entitlementSlug: 'api-calls',
      },
    ]);
    expect(toast.success).toHaveBeenCalledWith(
      'Pages.Entitlements.Mutation.Form.updateSuccess',
    );
  });

  it('sends the units of an AI credit entitlement along with an edit that does not touch them', async () => {
    setAiAccessInputsForTest(queryClient, { capability: true, flag: true });
    const credits = {
      ...opened,
      aggregationMethod: 'SUM',
      saleUnitFactor: 100,
      saleUnitPlural: 'packs',
      saleUnitSingular: 'pack',
      slug: 'ai-credits',
      type: 'NUMBER_AI_CREDIT',
      unitPlural: 'credits',
      unitSingular: 'credit',
    } as Entitlement;
    stored = credits;
    renderHook(() => useEntitlementMutationForm(credits), { wrapper });

    await submit({ description: 'Credits of the assistant' });

    expect(updates).toEqual([
      {
        body: expect.objectContaining({
          description: 'Credits of the assistant',
          saleUnitFactor: 100,
          saleUnitPlural: 'packs',
          saleUnitSingular: 'pack',
          unitPlural: 'credits',
          unitSingular: 'credit',
        }),
        entitlementSlug: 'ai-credits',
      },
    ]);
  });

  it('says the entitlement is gone when it was deleted meanwhile, and writes nothing', async () => {
    renderHook(() => useEntitlementMutationForm(opened), { wrapper });
    server.use(
      handleGetEntitlement(() =>
        HttpResponse.json(
          { detail: 'The entitlement does not exist', status: 404 },
          { status: 404 },
        ),
      ),
    );

    await submit({ description: 'Count API calls' });

    expect(updates).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith('The entitlement does not exist');
    expect(toast.success).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('says a refusal about a read-only pair above the buttons, in the words of the console, and clears it on the next send', async () => {
    const { result } = renderHook(() => useEntitlementMutationForm(opened), {
      wrapper,
    });
    const setFieldMeta = vi.fn();
    let refuse = true;
    server.use(
      handleUpdateEntitlement(() =>
        refuse
          ? HttpResponse.json(
              {
                code: 'UpdateEntitlement.ImmutableResetAnchor',
                detail: 'resetAnchor cannot be changed once set',
                status: 400,
                title: 'Bad Request',
              },
              { status: 400 },
            )
          : new HttpResponse(null, { status: 204 }),
      ),
    );

    await act(() =>
      captured.options.onSubmit({
        formApi: { getFieldMeta: () => ({}), setFieldMeta },
        value: { ...captured.options.defaultValues, description: 'Changed' },
      }),
    );

    expect(result.current.refusal).toBe(
      'Pages.Entitlements.Mutation.Form.Refusals.immutableResetAnchor',
    );
    // Not on a field: the field is read-only, and nothing to edit would mend it.
    expect(setFieldMeta).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();

    refuse = false;
    await act(() =>
      captured.options.onSubmit({
        formApi: { getFieldMeta: () => ({}), setFieldMeta },
        value: { ...captured.options.defaultValues, description: 'Changed' },
      }),
    );

    expect(result.current.refusal).toBeNull();
  });
});

// A combined entitlement (usageSource COMBINED_USAGE) sums other entitlements, its sources.
// It is a SUM that takes the window its sources share, which the API derives and refuses a
// value that is not theirs: the form sends none, on creation and on every edit, and nothing
// of a threshold, since nothing crosses on a sum.
describe('the form of a combined entitlement', () => {
  const credits = {
    ...opened,
    description: 'The credits a customer reads',
    id: 'entitlement-credits',
    name: 'Credits',
    resetAnchor: 'CALENDAR',
    resetPeriod: 'MONTH',
    slug: 'credits',
    sources: [
      { entitlementSlug: 'ai-credits', weight: '0.6' },
      { entitlementSlug: 'firecrawl-credits', weight: '0.4' },
    ],
    usageSource: 'COMBINED_USAGE',
    warningThresholdPercent: 0,
  } as Entitlement;
  const sources = [
    { entitlementSlug: 'firecrawl-credits', weight: '0.40' },
    { entitlementSlug: 'ai-credits', weight: '0.6' },
  ];

  it('creates it with its sources and the usage source, and sends no window, no threshold and nothing but a sum', async () => {
    const created: unknown[] = [];
    server.use(
      handleCreateEntitlement(async ({ request }) => {
        created.push(await request.json());

        return HttpResponse.json(credits, { status: 201 });
      }),
    );
    const onSuccess = vi.fn();
    renderHook(() => useEntitlementMutationForm(undefined, onSuccess), {
      wrapper,
    });

    await submit({
      aggregationMethod: 'AVERAGE',
      name: 'Credits',
      resetAnchor: 'LICENSE_START',
      resetPeriod: 'MONTH',
      sources,
      type: 'NUMBER',
      usageSource: 'COMBINED_USAGE',
      warningThresholdPercent: 50,
    });

    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      aggregationMethod: 'SUM',
      name: 'Credits',
      // As the API writes a weight back: 0.40 is 0.4.
      sources: [
        { entitlementSlug: 'firecrawl-credits', weight: '0.4' },
        { entitlementSlug: 'ai-credits', weight: '0.6' },
      ],
      type: 'NUMBER',
      usageSource: 'COMBINED_USAGE',
    });
    for (const member of [
      'resetPeriod',
      'resetAnchor',
      'warningThresholdPercent',
    ]) {
      expect(created[0]).not.toHaveProperty(member);
    }
    expect(onSuccess).toHaveBeenCalledWith(credits);
  });

  it('sends one counter for each instance with the creation of one: it counts per instance as it sums the counters of the whole instance', async () => {
    const created: unknown[] = [];
    server.use(
      handleCreateEntitlement(async ({ request }) => {
        created.push(await request.json());

        return HttpResponse.json(credits, { status: 201 });
      }),
    );
    renderHook(() => useEntitlementMutationForm(undefined, vi.fn()), {
      wrapper,
    });

    await submit({ name: 'Credits', sources, type: 'NUMBER', usageSource: 'COMBINED_USAGE' });

    expect(created[0]).toMatchObject({
      limitScope: 'INSTANCE',
      usageSource: 'COMBINED_USAGE',
    });
  });

  // Whatever scope the values still hold: an input stored before the two choices were made
  // exclusive says RESOURCE, which the API refuses on a combined entitlement.
  it('sends one counter for each instance whatever scope the values hold, which is what a combined entitlement is', async () => {
    const created: unknown[] = [];
    server.use(
      handleCreateEntitlement(async ({ request }) => {
        created.push(await request.json());

        return HttpResponse.json(credits, { status: 201 });
      }),
    );
    renderHook(() => useEntitlementMutationForm(undefined, vi.fn()), {
      wrapper,
    });

    await submit({
      limitScope: 'RESOURCE',
      name: 'Credits',
      sources,
      type: 'NUMBER',
      usageSource: 'COMBINED_USAGE',
    });

    expect(created[0]).toMatchObject({
      limitScope: 'INSTANCE',
      usageSource: 'COMBINED_USAGE',
    });
  });

  it('echoes one counter for each instance on an edit, as a combined entitlement stores it, whatever scope the values hold', async () => {
    stored = { ...credits, limitScope: 'INSTANCE' } as Entitlement;
    renderHook(() => useEntitlementMutationForm(stored), { wrapper });

    await submit({ description: 'Another description', limitScope: 'RESOURCE' });

    expect(updates).toHaveLength(1);
    expect(updates[0].body).toMatchObject({
      description: 'Another description',
      limitScope: 'INSTANCE',
      usageSource: 'COMBINED_USAGE',
    });
  });

  // The fields keep the two choices apart, and the form holds them apart when a field changes: a
  // combined entitlement is always summed, and always one counter for each instance. A restore
  // sets the values with `reset`, which no listener hears: `entitlementRecovery` mends what it
  // brings back (see the creation page's test), and the body above sends the scope whatever the
  // values hold.
  describe('what it keeps of the values when a field changes them', () => {
    const changed = (values: Record<string, unknown>) => {
      const setFieldValue = vi.fn();
      captured.options.listeners.onChange({
        formApi: {
          setFieldValue,
          state: {
            values: {
              ...captured.options.defaultValues,
              aggregationMethod: 'SUM',
              limitScope: 'INSTANCE',
              type: 'NUMBER',
              ...values,
            },
          },
        },
      });

      return setFieldValue;
    };

    it('takes a combined entitlement that counts per resource back to one counter for each instance', () => {
      renderHook(() => useEntitlementMutationForm(), { wrapper });

      const setFieldValue = changed({ limitScope: 'RESOURCE', usageSource: 'COMBINED_USAGE' });

      expect(setFieldValue).toHaveBeenCalledTimes(1);
      expect(setFieldValue).toHaveBeenCalledWith('limitScope', 'INSTANCE');
    });

    it('takes a combined entitlement that is not summed back to a sum, as it did before', () => {
      renderHook(() => useEntitlementMutationForm(), { wrapper });

      const setFieldValue = changed({
        aggregationMethod: 'AVERAGE',
        usageSource: 'COMBINED_USAGE',
      });

      expect(setFieldValue).toHaveBeenCalledTimes(1);
      expect(setFieldValue).toHaveBeenCalledWith('aggregationMethod', 'SUM');
    });

    it.each([
      ['a combined entitlement that counts per instance', { usageSource: 'COMBINED_USAGE' }],
      ['a calculated one that counts per resource', { limitScope: 'RESOURCE', usageSource: 'CALCULATED_USAGE' }],
      ['a calculated one that counts per instance', { usageSource: 'CALCULATED_USAGE' }],
      // Only a NUMBER has the choice: the scope a flag still holds from before is not read.
      ['a flag that kept the choice from a number', { limitScope: 'RESOURCE', type: 'BOOLEAN', usageSource: 'COMBINED_USAGE' }],
    ])('leaves %s as it is', (_name, values) => {
      renderHook(() => useEntitlementMutationForm(), { wrapper });

      expect(changed(values)).not.toHaveBeenCalled();
    });
  });

  it('creates a calculated number as calculated, with no source, even if lines were left on the form', async () => {
    const created: unknown[] = [];
    server.use(
      handleCreateEntitlement(async ({ request }) => {
        created.push(await request.json());

        return HttpResponse.json(opened, { status: 201 });
      }),
    );
    renderHook(() => useEntitlementMutationForm(undefined, vi.fn()), {
      wrapper,
    });

    await submit({
      name: 'API Calls',
      sources,
      type: 'NUMBER',
      usageSource: 'CALCULATED_USAGE',
    });

    expect(created[0]).toMatchObject({ usageSource: 'CALCULATED_USAGE' });
    expect(created[0]).not.toHaveProperty('sources');
  });

  it.each([
    ['a flag', 'BOOLEAN'],
    ['a configuration', 'CONFIG'],
  ] as const)(
    'says nothing of where the usage of %s comes from, which the API refuses (400)',
    async (_name, type) => {
      const created: unknown[] = [];
      server.use(
        handleCreateEntitlement(async ({ request }) => {
          created.push(await request.json());

          return HttpResponse.json(opened, { status: 201 });
        }),
      );
      renderHook(() => useEntitlementMutationForm(undefined, vi.fn()), {
        wrapper,
      });

      await submit({ name: 'Support', type, usageSource: 'COMBINED_USAGE' });

      expect(created[0]).not.toHaveProperty('usageSource');
      expect(created[0]).not.toHaveProperty('sources');
    },
  );

  it('does not let a credit pool be combined, which a type changed on the form would leave behind', async () => {
    setAiAccessInputsForTest(queryClient, { capability: true, flag: true });
    const created: unknown[] = [];
    server.use(
      handleCreateEntitlement(async ({ request }) => {
        created.push(await request.json());

        return HttpResponse.json(opened, { status: 201 });
      }),
    );
    renderHook(() => useEntitlementMutationForm(undefined, vi.fn()), {
      wrapper,
    });

    await submit({
      name: 'Pool',
      sources,
      type: 'NUMBER_AI_CREDIT',
      usageSource: 'COMBINED_USAGE',
    });

    expect(created[0]).toMatchObject({ usageSource: 'CALCULATED_USAGE' });
    expect(created[0]).not.toHaveProperty('sources');
  });

  it('sends the new sources of an edit on top of the entitlement as the API holds it, and no window, which the sources may have moved', async () => {
    stored = credits;
    renderHook(() => useEntitlementMutationForm(credits), { wrapper });

    await submit({
      sources: [
        { entitlementSlug: 'ai-credits', weight: '0.5' },
        { entitlementSlug: 'firecrawl-credits', weight: '0.5' },
      ],
    });

    expect(updates).toHaveLength(1);
    expect(updates[0].entitlementSlug).toBe('credits');
    expect(updates[0].body).toMatchObject({
      aggregationMethod: 'SUM',
      sources: [
        { entitlementSlug: 'ai-credits', weight: '0.5' },
        { entitlementSlug: 'firecrawl-credits', weight: '0.5' },
      ],
      usageSource: 'COMBINED_USAGE',
    });
    for (const member of ['resetPeriod', 'resetAnchor']) {
      expect(updates[0].body).not.toHaveProperty(member);
    }
  });

  it('keeps the sources that another tab saved when the edit is about something else', async () => {
    renderHook(() => useEntitlementMutationForm(credits), { wrapper });
    // The weights were changed elsewhere since the form opened.
    stored = {
      ...credits,
      sources: [
        { entitlementSlug: 'ai-credits', weight: '0.9' },
        { entitlementSlug: 'firecrawl-credits', weight: '0.1' },
      ],
    };

    await submit({ description: 'Another description' });

    expect(updates[0].body).toMatchObject({
      description: 'Another description',
      sources: [
        { entitlementSlug: 'ai-credits', weight: '0.9' },
        { entitlementSlug: 'firecrawl-credits', weight: '0.1' },
      ],
    });
  });

  // A refusal about what the person chose is shown on the sources, in the words of the console,
  // and not in a toast with the English of the API.
  it.each([
    ['UpdateEntitlement.SourceWindowMismatch', 'sourceWindowMismatch'],
    ['UpdateEntitlement.CombinedWindowMismatch', 'sourceWindowMismatch'],
    ['UpdateEntitlement.SourceIsCombined', 'sourceIsCombined'],
    ['UpdateEntitlement.SourceIsPerResource', 'sourceIsPerResource'],
    [
      'UpdateEntitlement.SourceUnsupportedAggregation',
      'sourceUnsupportedAggregation',
    ],
    ['UpdateEntitlement.SourceUnsupportedType', 'sourceUnsupportedType'],
    ['UpdateEntitlement.SourceNotFound', 'sourceNotFound'],
  ] as const)(
    'shows the refusal %s on the sources',
    async (code, sentence) => {
      stored = credits;
      renderHook(() => useEntitlementMutationForm(credits), { wrapper });
      // The API answers a source that does not exist with a 404, the other
      // refusals about the sources with a 422.
      const status = code === 'UpdateEntitlement.SourceNotFound' ? 404 : 422;
      server.use(
        handleUpdateEntitlement(() =>
          HttpResponse.json(
            { code, detail: 'The API says it in English', status },
            { status },
          ),
        ),
      );
      const setFieldMeta = vi.fn();
      const formApi = {
        getFieldMeta: () => ({}),
        getFieldValue: () => sources,
        setFieldMeta,
        store: { subscribe: () => ({ unsubscribe: vi.fn() }) },
      };

      await act(() =>
        captured.options.onSubmit({
          formApi,
          value: { ...captured.options.defaultValues, sources },
        }),
      );

      expect(setFieldMeta).toHaveBeenCalledWith('sources', expect.any(Function));
      const [, update] = setFieldMeta.mock.calls[0];
      expect(update({}).errorMap.onServer.message).toBe(
        `Pages.Entitlements.Mutation.Form.Refusals.${sentence}`,
      );
      expect(toast.error).not.toHaveBeenCalled();
    },
  );

  // The same refusal on a creation, which names the sources the form read from the catalogue
  // before another tab made one of them count per resource.
  it('shows the refusal of a source that counts per resource on the sources of a creation', async () => {
    renderHook(() => useEntitlementMutationForm(), { wrapper });
    server.use(
      handleCreateEntitlement(() =>
        HttpResponse.json(
          {
            code: 'CreateEntitlement.SourceIsPerResource',
            detail: 'The API says it in English',
            status: 422,
          },
          { status: 422 },
        ),
      ),
    );
    const setFieldMeta = vi.fn();
    const formApi = {
      getFieldMeta: () => ({}),
      getFieldValue: () => sources,
      setFieldMeta,
      store: { subscribe: () => ({ unsubscribe: vi.fn() }) },
    };

    await act(() =>
      captured.options.onSubmit({
        formApi,
        value: {
          ...captured.options.defaultValues,
          name: 'Credits',
          sources,
          usageSource: 'COMBINED_USAGE',
        },
      }),
    );

    expect(setFieldMeta).toHaveBeenCalledWith('sources', expect.any(Function));
    const [, update] = setFieldMeta.mock.calls[0];
    expect(update({}).errorMap.onServer.message).toBe(
      'Pages.Entitlements.Mutation.Form.Refusals.sourceIsPerResource',
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  // The form holds the scope of a combined entitlement at one counter for each instance and locks
  // it, so a refusal of it has no control to be shown on that the person could use to mend it.
  it('says above the buttons that a combined entitlement counts per instance', async () => {
    const { result } = renderHook(() => useEntitlementMutationForm(), { wrapper });
    server.use(
      handleCreateEntitlement(() =>
        HttpResponse.json(
          {
            code: 'CreateEntitlement.CombinedLimitScopeMustBeInstance',
            detail: 'The API says it in English',
            status: 422,
          },
          { status: 422 },
        ),
      ),
    );
    const setFieldMeta = vi.fn();

    await act(() =>
      captured.options.onSubmit({
        formApi: { getFieldMeta: () => ({}), setFieldMeta },
        value: {
          ...captured.options.defaultValues,
          limitScope: 'RESOURCE',
          name: 'Credits',
          sources,
          usageSource: 'COMBINED_USAGE',
        },
      }),
    );

    expect(result.current.refusal).toBe(
      'Pages.Entitlements.Mutation.Form.Refusals.combinedLimitScope',
    );
    expect(setFieldMeta).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('says that an entitlement a combined one sums cannot take a reset cadence above the buttons', async () => {
    stored = opened;
    const { result } = renderHook(() => useEntitlementMutationForm(opened), {
      wrapper,
    });
    server.use(
      handleUpdateEntitlement(() =>
        HttpResponse.json(
          {
            code: 'UpdateEntitlement.SourceWindowLocked',
            detail: 'entitlement "api-calls" is a source of credits',
            status: 422,
          },
          { status: 422 },
        ),
      ),
    );
    const setFieldMeta = vi.fn();

    await act(() =>
      captured.options.onSubmit({
        formApi: { getFieldMeta: () => ({}), setFieldMeta },
        value: { ...captured.options.defaultValues, resetPeriod: 'MONTH' },
      }),
    );

    expect(result.current.refusal).toBe(
      'Pages.Entitlements.Mutation.Form.Refusals.sourceWindowLocked',
    );
    expect(setFieldMeta).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});

// What the limit applies to is chosen once, for a NUMBER, and is nobody else's: the API refuses a
// scope on a Boolean or a Config entitlement (400), and an AI credit pool is one balance per instance.
describe('what the form sends of what the limit applies to', () => {
  it('sends the choice of a creation: one counter for each resource', async () => {
    renderHook(() => useEntitlementMutationForm(), { wrapper });

    await submit({ limitScope: 'RESOURCE', name: 'Sources per competitor' });

    expect(created).toEqual([
      expect.objectContaining({
        limitScope: 'RESOURCE',
        name: 'Sources per competitor',
        type: 'NUMBER',
      }),
    ]);
  });

  it('sends the default of the form, one counter for each instance, when nothing was chosen', async () => {
    renderHook(() => useEntitlementMutationForm(), { wrapper });

    await submit({ name: 'API calls' });

    expect(created).toEqual([expect.objectContaining({ limitScope: 'INSTANCE' })]);
  });

  it.each(['BOOLEAN', 'CONFIG'] as const)(
    'leaves the choice behind when the type moved to %s after it was made',
    async (type) => {
      renderHook(() => useEntitlementMutationForm(), { wrapper });

      await submit({
        aggregationMethod: undefined,
        limitScope: 'RESOURCE',
        name: 'A flag',
        type,
      });

      expect(created).toHaveLength(1);
      expect(created[0]).not.toHaveProperty('limitScope');
    },
  );

  it('leaves it out for an AI credit pool, which counts per instance', async () => {
    setAiAccessInputsForTest(queryClient, { capability: true, flag: true });
    renderHook(() => useEntitlementMutationForm(), { wrapper });

    await submit({
      limitScope: 'RESOURCE',
      name: 'Credits',
      type: 'NUMBER_AI_CREDIT',
    });

    expect(created).toHaveLength(1);
    expect(created[0]).not.toHaveProperty('limitScope');
  });

  it('echoes what an edit leaves alone, which cannot change, so the PUT is never read as a change of it', async () => {
    const perResource = { ...opened, limitScope: 'RESOURCE' } as Entitlement;
    stored = perResource;
    renderHook(() => useEntitlementMutationForm(perResource), { wrapper });

    await submit({ description: 'Sources followed for each competitor' });

    expect(updates).toEqual([
      {
        body: expect.objectContaining({
          description: 'Sources followed for each competitor',
          limitScope: 'RESOURCE',
        }),
        entitlementSlug: 'api-calls',
      },
    ]);
  });

  it('has none to echo for an entitlement that has none', async () => {
    const flag = {
      ...opened,
      aggregationMethod: undefined,
      slug: 'sso',
      type: 'BOOLEAN',
    } as Entitlement;
    stored = flag;
    renderHook(() => useEntitlementMutationForm(flag), { wrapper });

    await submit({ description: 'Single sign-on' });

    expect(updates).toHaveLength(1);
    expect(updates[0].body).not.toHaveProperty('limitScope');
  });
});
