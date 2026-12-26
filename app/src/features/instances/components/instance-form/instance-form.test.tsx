import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { type ReactElement, Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { getInstanceQueryKey } from '@/api-client/@tanstack/react-query.gen';
import { InstanceForm } from './instance-form';
import { serveInstanceApi } from './__tests__/instance-api-test-support';

const invalidateInstancesListQueriesSpy = vi.fn();
const mockRouterNavigate = vi.fn();
const instanceInformationFieldsSpy = vi.fn();
const startAttioSyncWatcherSpy = vi.fn();
const toastSuccessSpy = vi.fn();
const toastErrorSpy = vi.fn();
const setQueryDataSpy = vi.fn();
const mockQueryClient = {
  setQueryData: (...args: unknown[]) => setQueryDataSpy(...args),
};

let capturedFormOptions: {
  defaultValues: Record<string, unknown>;
  onSubmit: ({ value }: { value: Record<string, unknown> }) => Promise<void>;
};

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('sonner', () => ({
  toast: {
    error: (...args: unknown[]) => toastErrorSpy(...args),
    success: (...args: unknown[]) => toastSuccessSpy(...args),
  },
}));

vi.mock('@tanstack/react-router', () => ({
  useRouteContext: () => ({ queryClient: mockQueryClient }),
  useRouter: () => ({
    navigate: mockRouterNavigate,
  }),
}));

vi.mock('@/hooks/form', () => ({
  createFormSubmitHandler: () => () => undefined,
  useAppForm: (options: typeof capturedFormOptions) => {
    capturedFormOptions = options;

    return {
      handleSubmit: vi.fn(),
      AppForm: ({ children }: { children: React.ReactNode }) => children,
      SubmitButton: ({ label }: { label: string }) => label,
      Subscribe: ({
        children,
      }: {
        children: (state: {
          isDirty: boolean;
          isSubmitting: boolean;
          isValid: boolean;
          isValidating: boolean;
          values: Record<string, unknown>;
        }) => React.ReactNode;
      }) =>
        children({
          isDirty: true,
          isSubmitting: false,
          isValid: true,
          isValidating: false,
          values: {
            customerId: 'customer-1',
            description: 'Acme production',
            licenseDate: {
              from: new Date('2026-01-01T00:00:00.000Z'),
              to: new Date('2026-12-31T00:00:00.000Z'),
            },
            licenseSlug: 'starter',
            metadata: {},
            name: 'Acme Instance',
          },
        }),
    };
  },
}));

vi.mock('@/domains/crm-sync', () => ({
  startAttioSyncWatcher: (...args: unknown[]) =>
    startAttioSyncWatcherSpy(...args),
}));

vi.mock('@/functionals/stacked-form-dialog', () => ({
  StackedFormDialogDirtyState: () => null,
  useStackedFormDialogClose: () => undefined,
  StackedFormDialogCard: ({
    children,
    footer,
  }: {
    children: React.ReactNode;
    footer?: React.ReactNode;
  }) => (
    <div>
      {children}
      {footer}
    </div>
  ),
}));

vi.mock('@/functionals/step-stack', () => ({
  StepStack: ({ children }: { children: React.ReactNode }) => children,
  StepStackContainer: ({ children }: { children: React.ReactNode }) => children,
  StepStackPrevious: ({ children }: { children: React.ReactNode }) => children,
  StepStackStep: ({ children }: { children: React.ReactNode }) => children,
  useStepStack: () => ({ nextStep: vi.fn() }),
  useStepStackContext: () => ({ activeIndex: 0 }),
  useStepStackStepState: () => ({ isActive: true }),
}));

vi.mock('./instance-form-sections', () => ({
  InstanceInformationFields: (props: unknown) => {
    instanceInformationFieldsSpy(props);
    return <div>info</div>;
  },
  InstanceLicenseFields: () => <div>license</div>,
}));

vi.mock('./instance-form-deployment-fields', () => ({
  InstanceDeploymentFields: () => <div>deployment</div>,
}));

vi.mock('./instance-form-metadata-fields', () => ({
  InstanceMetadataFields: () => <div>metadata</div>,
}));

vi.mock('../../hooks/instance-query-invalidation', () => ({
  invalidateInstanceQueries: vi.fn(),
  invalidateInstancesListQueries: (...args: unknown[]) =>
    invalidateInstancesListQueriesSpy(...args),
}));

let queryClient: QueryClient;

// The form suspends until the lists it offers have loaded: the mocked
// information section appears once they have. Under the whole suite's load that
// can take longer than findBy's default second.
const renderForm = async (form: ReactElement) => {
  render(
    <QueryClientProvider client={queryClient}>
      <Suspense fallback={null}>{form}</Suspense>
    </QueryClientProvider>,
  );
  await screen.findByText('info', undefined, { timeout: 4000 });
};

describe('InstanceForm', () => {
  let api: ReturnType<typeof serveInstanceApi>;

  beforeEach(() => {
    capturedFormOptions = undefined as never;
    queryClient = new QueryClient({
      defaultOptions: {
        mutations: { retry: false },
        queries: { retry: false },
      },
    });
    api = serveInstanceApi();
    setQueryDataSpy.mockReset();
    invalidateInstancesListQueriesSpy.mockReset();
    instanceInformationFieldsSpy.mockReset();
    mockRouterNavigate.mockReset();
    startAttioSyncWatcherSpy.mockReset();
    toastSuccessSpy.mockReset();
    toastErrorSpy.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // The module is loaded long before these clocks are set, as in a tab that
  // was left open since the day before.
  it.each([
    ['for any customer', undefined],
    ['for one customer', { id: 'customer-1', name: 'Acme Corp' }],
  ])(
    'proposes a licence period that starts when the form opens, %s',
    async (_, lockedCustomer) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2030-03-15T12:00:00.000Z'));

      await renderForm(
        <InstanceForm lockedCustomer={lockedCustomer} onSuccess={vi.fn()} />,
      );

      expect(capturedFormOptions.defaultValues.licenseDate).toEqual({
        from: new Date('2030-03-15T12:00:00.000Z'),
        to: new Date('2031-03-15T12:00:00.000Z'),
      });
    },
  );

  it('prefills and locks the customer in the customer-scoped create flow', async () => {
    await renderForm(
      <InstanceForm
        lockedCustomer={{ id: 'customer-1', name: 'Acme Corp' }}
        onSuccess={vi.fn()}
      />,
    );

    expect(capturedFormOptions.defaultValues.customerId).toBe('customer-1');
    expect(api.customerListReads).toBe(0);
    expect(instanceInformationFieldsSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        customerFieldDisabled: true,
      }),
    );

    await act(() =>
      capturedFormOptions.onSubmit({
        value: {
          customerId: 'customer-1',
          description: 'Acme production',
          licenseDate: {
            from: new Date('2026-01-01T00:00:00.000Z'),
            to: new Date('2026-12-31T00:00:00.000Z'),
          },
          licenseSlug: 'starter',
          metadata: { tier: 'gold' },
          name: 'Acme Instance',
        },
      }),
    );

    // No deployment zone and no slug: the undefined fields are left out of
    // the JSON the API receives.
    expect(api.writes).toEqual([
      {
        op: 'create',
        body: {
          customerId: 'customer-1',
          description: 'Acme production',
          endLicenseDate: '2026-12-31T00:00:00.000Z',
          licenseId: 'license-1',
          metadata: { tier: 'gold' },
          name: 'Acme Instance',
          startLicenseDate: '2026-01-01T00:00:00.000Z',
        },
      },
    ]);
    // Cached for the page creation lands on, so its route does not fetch it.
    expect(setQueryDataSpy).toHaveBeenCalledWith(
      getInstanceQueryKey({ path: { instanceSlug: 'acme-instance' } }),
      { integrations: {}, slug: 'acme-instance' },
    );
    expect(invalidateInstancesListQueriesSpy).toHaveBeenCalled();
    expect(startAttioSyncWatcherSpy).toHaveBeenCalledWith({
      queryClient: mockQueryClient,
      entityKind: 'instance',
      entitySlug: 'acme-instance',
      integrations: {},
    });
    expect(toastSuccessSpy).toHaveBeenCalledWith(
      'Pages.Customers.Instances.Mutation.Form.createSuccess',
    );
  });
});
