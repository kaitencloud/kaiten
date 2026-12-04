import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Entitlement } from '@/api-client';
import { EntitlementForm } from '../entitlement-form';

// Mock external dependencies only
const mockNavigate = vi.fn();
const rollout = vi.hoisted(() => ({ available: false }));
vi.mock('@/domains/ai-credits/use-ai-access', () => ({ useAiAccess: () => ({ available: rollout.available, isPending: false, allows: () => rollout.available }) }));

// The Subscribe mock reads this, so a test can drive the branches that key off
// aggregationMethod and resetPeriod.
const formState = vi.hoisted(() => ({
  values: {} as Record<string, unknown>,
}));
const defaultFormValues = {
  name: '',
  slug: '',
  type: 'NUMBER',
  aggregationMethod: 'SUM',
  resetPeriod: 'NONE',
};
const mockQueryClient = {
  invalidateQueries: vi.fn(),
};

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mockNavigate,
  useRouteContext: () => ({ queryClient: mockQueryClient }),
  useRouter: () => ({
    navigate: mockNavigate,
  }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    // The number fields group their digits in the console's language.
    i18n: { resolvedLanguage: 'fr' },
    t: (key: string, options?: Record<string, string>) => {
      const translations: Record<string, string> = {
        'Pages.Entitlements.Mutation.Form.Labels.name': 'Nom',
        'Pages.Entitlements.Mutation.Form.Labels.slug': 'Slug',
        'Pages.Entitlements.Mutation.Form.Placeholders.slug': 'appels-api',
        'Pages.Entitlements.Mutation.Form.Descriptions.slugGenerated':
          'Généré à partir du nom, ex. « {{example}} »',
        'Pages.Entitlements.Mutation.Form.Descriptions.slugSet':
          'Utilisé tel quel',
        'Pages.Entitlements.Mutation.Form.Descriptions.slugLocked':
          'Défini à la création',
        'Pages.Entitlements.Mutation.Form.Labels.description': 'Description',
        'Pages.Entitlements.Mutation.Form.Labels.type': 'Type',
        'Pages.Entitlements.Mutation.Form.Labels.aggregationMethod':
          "Méthode d'agrégation",
        'Pages.Entitlements.Mutation.Form.Placeholders.name': 'Entrez le nom',
        'Pages.Entitlements.Mutation.Form.Placeholders.description':
          'Entrez la description',
        'Pages.Entitlements.Mutation.Form.createButton': 'Créer',
        'Pages.Entitlements.Mutation.Form.updateButton': 'Mettre à jour',
        'Pages.Entitlements.Mutation.Form.Errors.name': 'Le nom est requis',
        'Pages.Entitlements.Mutation.Form.Labels.units': 'Unités',
        'Pages.Entitlements.Mutation.Form.Labels.unitSingular':
          'Unité (singulier)',
        'Pages.Entitlements.Mutation.Form.Labels.unitPlural': 'Unité (pluriel)',
        'Pages.Entitlements.Mutation.Form.Labels.saleUnitsToggle':
          'La fonctionnalité est vendue dans une unité différente',
        'Pages.Entitlements.Mutation.Form.Labels.saleUnitSingular':
          'Unité de vente (singulier)',
        'Pages.Entitlements.Mutation.Form.Labels.saleUnitPlural':
          'Unité de vente (pluriel)',
        'Pages.Entitlements.Mutation.Form.Labels.saleUnitFactor': 'Calcul',
        'Pages.Entitlements.Mutation.Form.Labels.saleUnitFactorOne':
          'Une unité de vente',
        'Pages.Entitlements.Mutation.Form.Labels.saleUnitFactorValue':
          'Unités de base par unité de vente',
        'Pages.Entitlements.Mutation.Form.Labels.userFacing':
          'Visible côté client',
        'Pages.Entitlements.Mutation.Form.Labels.displayOrder':
          "Ordre d'affichage",
        'Pages.Entitlements.Mutation.Form.Labels.resetPeriod':
          "Remise à zéro de l'usage",
        'Pages.Entitlements.Mutation.Form.Labels.resetAnchor':
          'Fenêtre alignée sur',
        'Pages.Entitlements.Mutation.Form.Labels.limitScope':
          "La limite s'applique à",
        'Pages.Entitlements.Mutation.Form.Descriptions.limitScope':
          'Choisi une fois',
        'Pages.Entitlements.Mutation.Form.Descriptions.limitScopeLocked':
          'Défini à la création du droit',
        'Pages.Entitlements.Mutation.Form.Descriptions.limitScopeCombined':
          'Un droit combiné compte par instance',
        'Pages.Entitlements.LimitScopes.INSTANCE': 'Un compteur par instance',
        'Pages.Entitlements.LimitScopes.RESOURCE': 'Un compteur par ressource',
        'Pages.Entitlements.Mutation.Form.Labels.usageSource':
          "Source de l'usage",
        'Pages.Entitlements.UsageSources.CALCULATED_USAGE': 'Calculé',
        'Pages.Entitlements.UsageSources.COMBINED_USAGE': 'Combiné',
        'Pages.Entitlements.UsageSources.combinedUnavailable':
          'Combiné (pas avec un compteur par ressource)',
        'Pages.Entitlements.EntitlementTypes.BOOLEAN': 'Booléen',
        'Pages.Entitlements.EntitlementTypes.NUMBER': 'Nombre',
        'Pages.Entitlements.EntitlementTypes.CONFIG': 'Config',
        'Pages.Entitlements.AggregationMethods.COUNT': 'Comptage',
        'Pages.Entitlements.AggregationMethods.SUM': 'Somme',
        'Pages.Entitlements.AggregationMethods.LATEST': 'Dernier',
        'Pages.Entitlements.Mutation.Form.Descriptions.resetPeriodLatest':
          '« Dernier » ne peut pas être combiné à une remise à zéro périodique.',
      };
      return (translations[key] || key).replace(
        /\{\{(\w+)\}\}/g,
        (_match, name: string) => options?.[name] ?? '',
      );
    },
  }),
}));

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

vi.mock('../../groups/entitlement-group-selector', () => ({
  EntitlementGroupSelector: () => (
    <div data-testid="entitlement-group-selector" />
  ),
}));

// The lines of sources read the store of a real form, which the mock of the form hook has none of.
vi.mock('../entitlement-sources-fields', () => ({
  EntitlementSourcesFields: () => <div data-testid="entitlement-sources-fields" />,
}));

vi.mock('@/components/form/fields/form-field', () => ({
  default: ({
    children,
    description,
    label,
  }: {
    children: (field: {
      handleBlur: () => void;
      handleChange: (value: string[]) => void;
      value: string[];
    }) => ReactNode;
    description?: string;
    label?: string;
  }) => (
    <div>
      {label ? <label>{label}</label> : null}
      {description ? <div>{description}</div> : null}
      {children({
        handleBlur: vi.fn(),
        handleChange: vi.fn(),
        value: [],
      })}
    </div>
  ),
}));

// Mock Zod schema
// The entitlement schema is stubbed; every other schema stays real, since the form
// reads the problem documents of the API through the billing domain, which builds on them.
vi.mock('@/api-client/zod.gen', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api-client/zod.gen')>();
  const schema: {
    safeParse: () => unknown;
    extend?: () => unknown;
    superRefine?: () => unknown;
  } = {
    safeParse: () => ({ success: true, data: {} }),
  };
  schema.extend = () => schema;
  schema.superRefine = () => schema;

  return {
    ...actual,
    zEntitlementWritable: {
      pick: () => schema,
      shape: {
        name: { min: () => ({}) },
        usageSource: { unwrap: () => ({}) },
      },
    },
  };
});

// Mock form hook (complex abstraction with internal state)
vi.mock('@/hooks/form', () => ({
  createFormSubmitHandler: (handleSubmit: () => void) => () => handleSubmit(),
  useAppForm: () => ({
    handleSubmit: vi.fn(),
    setFieldValue: vi.fn(),
    AppForm: ({ children }: { children: ReactNode }) => (
      <div data-testid="app-form">{children}</div>
    ),
    AppField: ({ children, name }: { children: any; name: string }) => (
      <div data-testid={`field-${name}`}>
        {children({
          TextField: ({ label, ...props }: any) => (
            <div>
              <label>{label}</label>
              <input {...props} />
            </div>
          ),
          TextAreaField: ({ label, ...props }: any) => (
            <div>
              <label>{label}</label>
              <textarea {...props} />
            </div>
          ),
          SelectField: ({
            getOptionLabel,
            getOptionValue,
            isOptionDisabled,
            label,
            options = [],
            ...props
          }: any) => (
            <div>
              <label>{label}</label>
              <select {...props}>
                {options.map((option: unknown) => (
                  <option
                    disabled={isOptionDisabled?.(option) ?? false}
                    key={getOptionValue(option)}
                    value={getOptionValue(option)}
                  >
                    {getOptionLabel(option)}
                  </option>
                ))}
              </select>
            </div>
          ),
        })}
      </div>
    ),
    Subscribe: ({ children, selector }: { children: any; selector: any }) => {
      // Defaults to a NUMBER meter on a lifetime counter, so the
      // aggregationMethod and reset-cadence fields render.
      return children(selector({ values: formState.values }));
    },
    SubmitButton: ({ label, ...props }: any) => (
      <button type="submit" {...props}>
        {label}
      </button>
    ),
  }),
}));

vi.mock('@/functionals/stacked-form-dialog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/functionals/stacked-form-dialog')>()),
  StackedFormDialogCard: ({
    children,
    footer,
  }: {
    children: ReactNode;
    footer?: ReactNode;
  }) => (
    <div>
      {children}
      {footer}
    </div>
  ),
}));

vi.mock('@/functionals/step-stack', () => ({
  StepStack: ({ children }: { children: ReactNode }) => children,
  StepStackContainer: ({ children }: { children: ReactNode }) => children,
  StepStackPrevious: ({ children }: { children: ReactNode }) => children,
  StepStackStep: ({ children }: { children: ReactNode }) => children,
  useStepStack: () => ({
    activeIndex: 0,
    nextStep: vi.fn(),
  }),
}));

const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
};

describe('EntitlementForm', () => {
  beforeEach(() => {
    rollout.available = false;
    vi.clearAllMocks();
    formState.values = { ...defaultFormValues };
  });

  describe('Create mode', () => {
    it('renders the form with create button when no entitlement is provided', () => {
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(screen.getByTestId('app-form')).toBeInTheDocument();
      expect(screen.getByTestId('field-name')).toBeInTheDocument();
      expect(screen.getByTestId('field-description')).toBeInTheDocument();
      expect(screen.getByTestId('field-groupSlugs')).toBeInTheDocument();
      expect(screen.getByText('Créer')).toBeInTheDocument();
    });

    it('keeps ordinary identity and unit fields visible without AI disclosures', () => {
      render(<EntitlementForm />, { wrapper: createWrapper() });
      expect(screen.getByTestId('field-description')).toBeVisible();
      expect(screen.getByTestId('field-groupSlugs')).toBeVisible();
      expect(screen.getByTestId('field-description').closest('details')).toBeNull();
      expect(screen.getByTestId('field-unitSingular').closest('details')).toBeNull();
      expect(screen.queryByTestId('field-warningThresholdPercent')).not.toBeInTheDocument();
    });

    it('renders all form fields', () => {
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(screen.getByTestId('field-name')).toBeInTheDocument();
      expect(screen.getByTestId('field-description')).toBeInTheDocument();
      expect(
        screen.getByTestId('entitlement-group-selector'),
      ).toBeInTheDocument();
      expect(screen.getByTestId('field-type')).toBeInTheDocument();
      expect(
        screen.getByRole('option', { name: 'Config' }),
      ).toBeInTheDocument();
    });

    it('names the Type and Aggregation options in the language of the console', () => {
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(
        screen.getByRole('option', { name: 'Booléen' }),
      ).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Nombre' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Somme' })).toBeInTheDocument();
      expect(
        screen.getByRole('option', { name: 'Comptage' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('option', { name: 'Sum' }),
      ).not.toBeInTheDocument();
    });
  });

  describe('Edit mode', () => {
    it('renders the form with update button when entitlement is provided', () => {
      const mockEntitlement: Entitlement = {
        id: '1',
        name: 'Test Entitlement',
        description: 'Test Description',
        type: 'NUMBER',
        aggregationMethod: 'COUNT',
        createdAt: '2026-03-01T09:00:00.000Z',
        updatedAt: '2026-03-01T09:00:00.000Z',
      };

      render(<EntitlementForm entitlement={mockEntitlement} />, {
        wrapper: createWrapper(),
      });

      expect(screen.getByTestId('app-form')).toBeInTheDocument();
      expect(screen.getByText('Mettre à jour')).toBeInTheDocument();
    });

    it('collapses the dialog to a single step when editing a non-NUMBER entitlement', () => {
      const booleanEntitlement: Entitlement = {
        id: '1',
        name: 'AI features',
        description: 'Access to AI-powered features',
        type: 'BOOLEAN',
        createdAt: '2026-03-01T09:00:00.000Z',
        updatedAt: '2026-03-01T09:00:00.000Z',
      };

      render(
        <EntitlementForm layout="dialog" entitlement={booleanEntitlement} />,
        { wrapper: createWrapper() },
      );

      // No immutable type step: the type select is gone and the update button
      // sits on the single identity step (no "Next").
      expect(screen.getByText('Mettre à jour')).toBeInTheDocument();
      expect(screen.queryByTestId('field-type')).not.toBeInTheDocument();
      expect(screen.queryByText('Common.next')).not.toBeInTheDocument();
    });

    it('keeps the meter configuration step for an AI credit entitlement', () => {
      rollout.available = true;
      const pool = { id: 'ai-pool', name: 'AI pool', slug: 'ai-pool', type: 'NUMBER_AI_CREDIT', aggregationMethod: 'SUM' } as Entitlement;
      formState.values.type = 'NUMBER_AI_CREDIT';
      render(<EntitlementForm layout="dialog" entitlement={pool} />, { wrapper: createWrapper() });
      expect(screen.getByText(/AI.Minimal.sumFixed/)).toBeInTheDocument();
      expect(screen.getByTestId('field-warningThresholdPercent')).toBeInTheDocument();
      expect(screen.getByTestId('field-unitSingular').closest('details')).not.toBeNull();
    });

    it('keeps the type step when editing a NUMBER entitlement', () => {
      const numberEntitlement: Entitlement = {
        id: '1',
        name: 'Seats',
        description: null,
        type: 'NUMBER',
        aggregationMethod: 'COUNT',
        createdAt: '2026-03-01T09:00:00.000Z',
        updatedAt: '2026-03-01T09:00:00.000Z',
      };

      render(
        <EntitlementForm layout="dialog" entitlement={numberEntitlement} />,
        { wrapper: createWrapper() },
      );

      expect(screen.getByTestId('field-type')).toBeInTheDocument();
    });
  });

  // What the limit applies to is a choice of a NUMBER entitlement, made once.
  describe('Limit scope field', () => {
    const scopeSelect = () =>
      within(screen.getByTestId('field-limitScope')).getByRole('combobox');

    it('offers one counter for each instance or for each resource, in the language of the console', () => {
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(screen.getByText("La limite s'applique à")).toBeInTheDocument();
      expect(
        within(scopeSelect())
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual(['Un compteur par instance', 'Un compteur par ressource']);
      expect(scopeSelect()).toBeEnabled();
      expect(scopeSelect()).toHaveAttribute('description', 'Choisi une fois');
    });

    it.each(['BOOLEAN', 'CONFIG'])('is not asked of a %s entitlement, which counts nothing', (type) => {
      formState.values = { ...defaultFormValues, type };
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(screen.queryByTestId('field-limitScope')).not.toBeInTheDocument();
    });

    it('is not asked of an AI credit pool, which is one balance for each instance', () => {
      rollout.available = true;
      formState.values = { ...defaultFormValues, type: 'NUMBER_AI_CREDIT' };
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(screen.queryByTestId('field-limitScope')).not.toBeInTheDocument();
    });

    it('shows what an existing entitlement has, locked, as the aggregation method is', () => {
      const perResource: Entitlement = {
        id: '1',
        name: 'Sources per competitor',
        description: null,
        type: 'NUMBER',
        aggregationMethod: 'SUM',
        limitScope: 'RESOURCE',
        createdAt: '2026-03-01T09:00:00.000Z',
        updatedAt: '2026-03-01T09:00:00.000Z',
      };

      render(<EntitlementForm entitlement={perResource} layout="dialog" />, {
        wrapper: createWrapper(),
      });

      expect(scopeSelect()).toBeDisabled();
      expect(scopeSelect()).toHaveAttribute(
        'description',
        'Défini à la création du droit',
      );
    });
  });

  // One counter for each resource and a combined usage exclude each other, in the two fields
  // that make the choices.
  describe('Limit scope and usage source, which exclude each other', () => {
    const scopeSelect = () =>
      within(screen.getByTestId('field-limitScope')).getByRole('combobox');
    const usageSourceOptions = () =>
      within(
        within(screen.getByTestId('field-usageSource')).getByRole('combobox'),
      ).getAllByRole('option') as HTMLOptionElement[];

    it('offers both while neither is chosen', () => {
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(usageSourceOptions().map((option) => [option.textContent, option.disabled])).toEqual([
        ['Calculé', false],
        ['Combiné', false],
      ]);
      expect(scopeSelect()).toBeEnabled();
    });

    it('lists Combined with the reason it cannot be chosen while the limit applies to each resource', () => {
      formState.values = { ...defaultFormValues, limitScope: 'RESOURCE' };
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(usageSourceOptions().map((option) => [option.textContent, option.disabled])).toEqual([
        ['Calculé', false],
        ['Combiné (pas avec un compteur par ressource)', true],
      ]);
      expect(scopeSelect()).toBeEnabled();
    });

    it('locks the limit once the usage is combined, and says why', () => {
      formState.values = {
        ...defaultFormValues,
        limitScope: 'INSTANCE',
        usageSource: 'COMBINED_USAGE',
      };
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(scopeSelect()).toBeDisabled();
      expect(scopeSelect()).toHaveAttribute('description', 'Un droit combiné compte par instance');
      expect(usageSourceOptions().every((option) => !option.disabled)).toBe(true);
    });

    it('says the same on a combined entitlement that exists, whose limit is locked either way', () => {
      formState.values = { ...defaultFormValues, usageSource: 'COMBINED_USAGE' };
      const combined: Entitlement = {
        id: '2',
        name: 'Credits',
        description: null,
        type: 'NUMBER',
        aggregationMethod: 'SUM',
        limitScope: 'INSTANCE',
        usageSource: 'COMBINED_USAGE',
        sources: [
          { entitlementSlug: 'ai-credits', weight: '0.6' },
          { entitlementSlug: 'firecrawl-credits', weight: '0.4' },
        ],
        createdAt: '2026-03-01T09:00:00.000Z',
        updatedAt: '2026-03-01T09:00:00.000Z',
      };

      render(<EntitlementForm entitlement={combined} layout="dialog" />, {
        wrapper: createWrapper(),
      });

      expect(scopeSelect()).toBeDisabled();
      expect(scopeSelect()).toHaveAttribute('description', 'Un droit combiné compte par instance');
    });
  });

  describe('User facing field', () => {
    it('renders the user facing switch in the identity step', () => {
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(
        screen.getByRole('switch', { name: 'Visible côté client' }),
      ).toBeInTheDocument();
    });

    it('renders the display order field in the identity step', () => {
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(screen.getByTestId('field-displayOrder')).toBeInTheDocument();
      expect(screen.getByText("Ordre d'affichage")).toBeInTheDocument();
    });
  });

  describe('Slug field', () => {
    const slugInput = () =>
      within(screen.getByTestId('field-slug')).getByRole('textbox');

    it('previews the slug of the typed name as the placeholder', () => {
      formState.values = { ...defaultFormValues, name: 'Storage Reads' };
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(slugInput()).toHaveAttribute('placeholder', 'storage-reads');
      expect(slugInput()).toHaveAttribute(
        'description',
        'Généré à partir du nom, ex. « storage-reads-3fa9c1 »',
      );
    });

    it('falls back to a generic example while the name is empty', () => {
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(slugInput()).toHaveAttribute('placeholder', 'appels-api');
      expect(slugInput()).toHaveAttribute(
        'description',
        'Généré à partir du nom, ex. « appels-api-3fa9c1 »',
      );
    });

    it('describes a slug typed in the form as used as it is', () => {
      formState.values = {
        ...defaultFormValues,
        name: 'Storage Reads',
        slug: 'reads-v2',
      };
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(slugInput()).toHaveAttribute('description', 'Utilisé tel quel');
    });

    it('shows the stored slug of an existing entitlement, locked', () => {
      const entitlement: Entitlement = {
        id: '1',
        name: 'Seats',
        slug: 'seats',
        description: null,
        type: 'BOOLEAN',
        createdAt: '2026-03-01T09:00:00.000Z',
        updatedAt: '2026-03-01T09:00:00.000Z',
      };

      render(<EntitlementForm entitlement={entitlement} />, {
        wrapper: createWrapper(),
      });

      expect(slugInput()).toHaveValue('seats');
      expect(slugInput()).toBeDisabled();
      expect(screen.getByText('Défini à la création')).toBeInTheDocument();
    });
  });

  describe('Unit fields', () => {
    it('renders the base unit inputs for NUMBER entitlements', () => {
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(screen.getByLabelText('Unité (singulier)')).toBeInTheDocument();
      expect(screen.getByLabelText('Unité (pluriel)')).toBeInTheDocument();
      expect(
        screen.getByRole('switch', {
          name: 'La fonctionnalité est vendue dans une unité différente',
        }),
      ).toBeInTheDocument();
    });

    it('hides the sale unit section until the toggle is enabled', () => {
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(
        screen.queryByLabelText('Unité de vente (singulier)'),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByLabelText('Unités de base par unité de vente'),
      ).not.toBeInTheDocument();
    });

    it('reveals the sale unit section and the calculation row when toggled on', () => {
      render(<EntitlementForm />, { wrapper: createWrapper() });

      fireEvent.click(
        screen.getByRole('switch', {
          name: 'La fonctionnalité est vendue dans une unité différente',
        }),
      );

      expect(
        screen.getByLabelText('Unité de vente (singulier)'),
      ).toBeInTheDocument();
      expect(
        screen.getByLabelText('Unité de vente (pluriel)'),
      ).toBeInTheDocument();
      expect(screen.getByLabelText('Une unité de vente')).toBeDisabled();
      expect(
        screen.getByLabelText('Unités de base par unité de vente'),
      ).toBeInTheDocument();
    });

    it('starts with the sale unit section open when the entitlement has sale units', () => {
      const entitlementWithUnits: Entitlement = {
        id: '1',
        name: 'Seats',
        description: null,
        type: 'NUMBER',
        aggregationMethod: 'SUM',
        unitSingular: 'seat',
        unitPlural: 'seats',
        saleUnitSingular: 'pack',
        saleUnitPlural: 'packs',
        saleUnitFactor: 3,
        createdAt: '2026-03-01T09:00:00.000Z',
        updatedAt: '2026-03-01T09:00:00.000Z',
      };
      // The section follows the values of the form, which the mocked form does not
      // derive from the entitlement: the real form is covered by the unit fields test.
      formState.values = {
        ...defaultFormValues,
        saleUnitFactor: 3,
        saleUnitPlural: 'packs',
        saleUnitSingular: 'pack',
      };

      render(<EntitlementForm entitlement={entitlementWithUnits} />, {
        wrapper: createWrapper(),
      });

      expect(
        screen.getByRole('switch', {
          name: 'La fonctionnalité est vendue dans une unité différente',
        }),
      ).toBeChecked();
      expect(
        screen.getByLabelText('Unité de vente (singulier)'),
      ).toBeInTheDocument();
    });
  });

  describe('Reset period fields', () => {
    const periodicEntitlement: Entitlement = {
      id: '1',
      name: 'API calls',
      description: null,
      type: 'NUMBER',
      aggregationMethod: 'SUM',
      resetPeriod: 'MONTH',
      resetAnchor: 'CALENDAR',
      createdAt: '2026-03-01T09:00:00.000Z',
      updatedAt: '2026-03-01T09:00:00.000Z',
    };
    const lifetimeEntitlement: Entitlement = {
      ...periodicEntitlement,
      resetPeriod: undefined,
      resetAnchor: undefined,
    };

    const cadenceSelect = () =>
      within(screen.getByTestId('field-resetPeriod')).getByRole('combobox');

    it('offers a reset cadence on a NUMBER entitlement', () => {
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(screen.getByTestId('field-resetPeriod')).toBeInTheDocument();
    });

    it('asks for the window alignment only once a cadence is picked', () => {
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(screen.queryByTestId('field-resetAnchor')).not.toBeInTheDocument();

      formState.values = { ...defaultFormValues, resetPeriod: 'MONTH' };
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(screen.getAllByTestId('field-resetAnchor').length).toBeGreaterThan(
        0,
      );
    });

    // The one-way door: the API refuses to change or remove a stored period,
    // so the form must stop offering it for edit.
    it('locks the cadence once the entitlement already has one', () => {
      formState.values = { ...defaultFormValues, resetPeriod: 'MONTH' };
      render(<EntitlementForm entitlement={periodicEntitlement} />, {
        wrapper: createWrapper(),
      });

      expect(cadenceSelect()).toBeDisabled();
      expect(
        within(screen.getByTestId('field-resetAnchor')).getByRole('combobox'),
      ).toBeDisabled();
    });

    // An entitlement created before this feature has no period yet and must
    // still be able to adopt one exactly once.
    it('leaves the cadence editable on a stored lifetime entitlement', () => {
      render(<EntitlementForm entitlement={lifetimeEntitlement} />, {
        wrapper: createWrapper(),
      });

      expect(cadenceSelect()).not.toBeDisabled();
    });

    describe('the billing date', () => {
      const anchorOptionLabels = () =>
        within(screen.getByTestId('field-resetAnchor'))
          .getAllByRole('option')
          .map((option) => option.textContent);

      it('is offered beside the other alignments on a month', () => {
        formState.values = { ...defaultFormValues, resetPeriod: 'MONTH' };
        render(<EntitlementForm />, { wrapper: createWrapper() });

        expect(anchorOptionLabels()).toEqual([
          'Pages.Entitlements.ResetAnchors.CALENDAR',
          'Pages.Entitlements.ResetAnchors.LICENSE_START',
          'Pages.Entitlements.ResetAnchors.BILLING_PERIOD',
        ]);
      });

      it('is listed on a short cadence with the reason it cannot be chosen', () => {
        formState.values = { ...defaultFormValues, resetPeriod: 'DAY' };
        render(<EntitlementForm />, { wrapper: createWrapper() });

        expect(anchorOptionLabels()).toContain(
          'Pages.Entitlements.ResetAnchors.billingPeriodUnavailable',
        );
        expect(anchorOptionLabels()).not.toContain(
          'Pages.Entitlements.ResetAnchors.BILLING_PERIOD',
        );
      });

      it('says what it does to the windows once it is the alignment', () => {
        formState.values = {
          ...defaultFormValues,
          resetAnchor: 'BILLING_PERIOD',
          resetPeriod: 'MONTH',
        };
        render(<EntitlementForm />, { wrapper: createWrapper() });

        expect(
          screen.getByTestId('reset-anchor-billing-period-hint'),
        ).toHaveTextContent(
          'Pages.Entitlements.Mutation.Form.Hints.resetAnchorBillingPeriod',
        );
      });

      it('says nothing of the sort for the other alignments', () => {
        formState.values = {
          ...defaultFormValues,
          resetAnchor: 'LICENSE_START',
          resetPeriod: 'MONTH',
        };
        render(<EntitlementForm />, { wrapper: createWrapper() });

        expect(
          screen.queryByTestId('reset-anchor-billing-period-hint'),
        ).not.toBeInTheDocument();
      });

      it('stays on a stored entitlement, whose alignment is read-only', () => {
        formState.values = {
          ...defaultFormValues,
          resetAnchor: 'BILLING_PERIOD',
          resetPeriod: 'YEAR',
        };
        render(
          <EntitlementForm
            entitlement={{
              ...periodicEntitlement,
              resetAnchor: 'BILLING_PERIOD',
              resetPeriod: 'YEAR',
            }}
          />,
          { wrapper: createWrapper() },
        );

        expect(
          within(screen.getByTestId('field-resetAnchor')).getByRole('combobox'),
        ).toBeDisabled();
        expect(
          screen.getByTestId('reset-anchor-billing-period-hint'),
        ).toBeInTheDocument();
      });
    });

    it('replaces the fields with an explanation for the LATEST aggregation', () => {
      formState.values = {
        ...defaultFormValues,
        aggregationMethod: 'LATEST',
        resetPeriod: 'MONTH',
      };
      render(<EntitlementForm />, { wrapper: createWrapper() });

      expect(screen.queryByTestId('field-resetPeriod')).not.toBeInTheDocument();
      expect(screen.queryByTestId('field-resetAnchor')).not.toBeInTheDocument();
      expect(
        screen.getByText(
          '« Dernier » ne peut pas être combiné à une remise à zéro périodique.',
        ),
      ).toBeInTheDocument();
    });
  });

  describe('Form structure', () => {
    it('renders submit button', () => {
      render(<EntitlementForm />, { wrapper: createWrapper() });

      const buttons = screen.getAllByRole('button');
      expect(buttons.length).toBeGreaterThan(0);
    });

    it('has proper form element', () => {
      render(<EntitlementForm layout="dialog" />, { wrapper: createWrapper() });

      // The real form is wrapped by the component, app-form is from our mock
      expect(screen.getByTestId('app-form')).toBeInTheDocument();
      const form = document.querySelector('form');
      const submitButton = screen.getByRole('button', { name: 'Créer' });

      expect(form).toBeInTheDocument();
      expect(form?.id).toBeTruthy();
      expect(submitButton).toHaveAttribute('form', form?.id);
    });
  });
});
