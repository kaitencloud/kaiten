import { z } from 'zod';
import type { Entitlement } from '@/api-client';
import { zEntitlementSource, zEntitlementWritable } from '@/api-client/zod.gen';
import { canonicalWeight } from '@/domains/entitlement-usage';
import {
  hasBillingPeriodOnWrongCadence,
  RESET_PERIOD_NONE,
  resetAnchorSchema,
  resetPeriodSchema,
} from './entitlement-reset-period.shared';
import { entitlementSlugSchema } from './entitlement-slug.shared';

// The generated schema already enforces a non-empty name, in words of its own. The
// console's rule comes first and pipes into it, so that an empty name is told in the
// translated message alone.
export const entitlementNameSchema = z
  .string()
  .min(1, { message: 'Pages.Entitlements.Mutation.Form.Errors.name' })
  .pipe(zEntitlementWritable.shape.name);

// Deviates from the generated schema (min 1) to tolerate the empty string of a
// cleared input while typing; emptiness is resolved by conditionUnitFields on
// submit and by the cross-field rules below.
const unitLabelSchema = z
  .string()
  .max(100, {
    message: 'Pages.Entitlements.Mutation.Form.Errors.unitLabelTooLong',
  })
  .optional();

const isLabelSet = (value?: string) => Boolean(value && value.trim() !== '');

// The order is a whole number, and the message for a fraction says so: the one of the generated
// schema is the bare type check of the validator. The generated schema still decides the range.
const displayOrderSchema = z
  .custom<number>((value) => Number.isInteger(value), {
    error: 'Pages.Entitlements.Mutation.Form.Errors.displayOrder',
  })
  .optional()
  .pipe(zEntitlementWritable.shape.displayOrder);

/** One source of a combined entitlement, as the form holds it. */
export type EntitlementSourceFormValues = {
  entitlementSlug: string;
  /** The weight as typed; a decimal string, `1` for a line that was just added. */
  weight: string;
};

export const DEFAULT_SOURCE_WEIGHT = '1';

/** A line of the sources, as the form adds it: nothing chosen, a weight of 1. */
export const newSourceRow = (): EntitlementSourceFormValues => ({
  entitlementSlug: '',
  weight: DEFAULT_SOURCE_WEIGHT,
});

/**
 * Whether the values describe a combined entitlement: where the usage comes from is
 * a choice of a NUMBER entitlement alone, the others (and the credit pools) have none.
 */
export const isCombinedFormValues = (
  values: Pick<EntitlementFormValues, 'type' | 'usageSource'>,
): boolean =>
  values.type === 'NUMBER' && values.usageSource === 'COMBINED_USAGE';

// The weight of a source is an exact decimal, strictly positive: the generated
// schema owns the shape (up to 8 digits and 10 decimals), a digit other than 0 makes
// it positive. One translated message tells both.
const isSourceWeight = (weight: string): boolean =>
  zEntitlementSource.shape.weight.safeParse(weight.trim()).success &&
  /[1-9]/.test(weight);

// Creating a schema for entitlement form based on the available fields
// Step 1 of both create wizards, dialog and page, holds every field of the identity: the
// name, the slug, the description, the groups, the icon, whether it is shown to customers and
// where it comes in the list. Next opens the second step only when all of them are valid; a
// field left out here would let an error through to the end, where nothing points at it.
export const entitlementIdentityStepSchema = zEntitlementWritable
  .pick({
    name: true,
    description: true,
    groupSlugs: true,
    icon: true,
    userFacing: true,
    displayOrder: true,
  })
  .extend({
    name: entitlementNameSchema,
    slug: entitlementSlugSchema,
    displayOrder: displayOrderSchema,
  });

export const entitlementFormSchema = zEntitlementWritable
  .pick({
    name: true,
    description: true,
    type: true,
    aggregationMethod: true,
    limitScope: true,
    groupSlugs: true,
    icon: true,
    userFacing: true,
    displayOrder: true,
    warningThresholdPercent: true,
  })
  .extend({
    name: entitlementNameSchema,
    // Optional: left blank, the API generates the slug from the name.
    slug: entitlementSlugSchema,
    displayOrder: displayOrderSchema,
    // Where the usage comes from is the one choice of a NUMBER entitlement that the form
    // holds whatever the type: it is dropped from the request for any other.
    usageSource: zEntitlementWritable.shape.usageSource.unwrap(),
    // Checked below, and only for a combined entitlement: a line left blank on a
    // calculated one is not an error, it is a line nobody sees. The line is the generated
    // one with its two fields loosened to plain strings, so that a blank one is told in the
    // words of the locales and not the validator's.
    sources: z.array(
      zEntitlementSource.extend({
        entitlementSlug: z.string(),
        weight: z.string(),
      }),
    ),
    unitSingular: unitLabelSchema,
    unitPlural: unitLabelSchema,
    saleUnitSingular: unitLabelSchema,
    saleUnitPlural: unitLabelSchema,
    saleUnitFactor: z
      .number()
      .gt(0, {
        message: 'Pages.Entitlements.Mutation.Form.Errors.saleUnitFactor',
      })
      .optional(),
    resetPeriod: resetPeriodSchema,
    resetAnchor: resetAnchorSchema,
  })
  .superRefine((values, ctx) => {
    const combined = isCombinedFormValues(values);
    if (combined) {
      addSourceIssues(values.sources, ctx);
    }

    // A combined entitlement shows no reset period and sends none: the pair it may still
    // hold, from before it was combined, is not read.
    if (!combined && hasBillingPeriodOnWrongCadence(values)) {
      ctx.addIssue({
        code: 'custom',
        path: ['resetAnchor'],
        message: 'Pages.Entitlements.Mutation.Form.Errors.resetAnchorCadence',
      });
    }

    if (
      values.type === 'NUMBER_AI_CREDIT' &&
      values.aggregationMethod !== 'SUM'
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['aggregationMethod'],
        message: 'AI.sumRequired',
      });
    }
    const baseSingular = isLabelSet(values.unitSingular);
    const basePlural = isLabelSet(values.unitPlural);
    const saleFlags = [
      [isLabelSet(values.saleUnitSingular), 'saleUnitSingular'],
      [isLabelSet(values.saleUnitPlural), 'saleUnitPlural'],
      [
        values.saleUnitFactor != null && Number.isFinite(values.saleUnitFactor),
        'saleUnitFactor',
      ],
    ] as const;
    const saleSetCount = saleFlags.filter(([set]) => set).length;

    if (baseSingular !== basePlural) {
      ctx.addIssue({
        code: 'custom',
        path: [baseSingular ? 'unitPlural' : 'unitSingular'],
        message: 'Pages.Entitlements.Mutation.Form.Errors.unitPair',
      });
    }

    if (saleSetCount > 0 && saleSetCount < 3) {
      for (const [set, field] of saleFlags) {
        if (!set) {
          ctx.addIssue({
            code: 'custom',
            path: [field],
            message: 'Pages.Entitlements.Mutation.Form.Errors.saleUnitTrio',
          });
        }
      }
    }

    if (saleSetCount === 3 && !(baseSingular && basePlural)) {
      ctx.addIssue({
        code: 'custom',
        path: ['unitSingular'],
        message: 'Pages.Entitlements.Mutation.Form.Errors.saleUnitRequiresBase',
      });
    }
  });

export type EntitlementFormValues = z.infer<typeof entitlementFormSchema>;

/**
 * The rules of the sources of a combined entitlement that need no catalogue: at least
 * two, each named once, each with a weight. What an entitlement must be to be a source
 * (its type, its aggregation, its window) is not asked here: the picker offers no other,
 * and the API says it, in a 422, to a client that sent one anyway.
 */
function addSourceIssues(
  sources: readonly EntitlementSourceFormValues[],
  ctx: z.RefinementCtx,
) {
  const form = 'Pages.Entitlements.Mutation.Form.Errors';
  const named = new Set<string>();

  if (sources.length < 2) {
    ctx.addIssue({
      code: 'custom',
      message: `${form}.sourcesMin`,
      path: ['sources'],
    });
  }
  sources.forEach(({ entitlementSlug, weight }, index) => {
    if (entitlementSlug === '') {
      ctx.addIssue({
        code: 'custom',
        message: `${form}.sourceRequired`,
        path: ['sources', index, 'entitlementSlug'],
      });
    } else if (named.has(entitlementSlug)) {
      ctx.addIssue({
        code: 'custom',
        message: `${form}.sourceDuplicate`,
        path: ['sources', index, 'entitlementSlug'],
      });
    }
    named.add(entitlementSlug);
    if (!isSourceWeight(weight)) {
      ctx.addIssue({
        code: 'custom',
        message: `${form}.sourceWeight`,
        path: ['sources', index, 'weight'],
      });
    }
  });
}

/**
 * The sources of a stored combined entitlement, as the dialog that edits them holds
 * them: the rules of the creation form, so that both accept the same lines.
 */
export const entitlementSourcesFormSchema = z
  .object({
    sources: z.array(
      zEntitlementSource.extend({
        entitlementSlug: z.string(),
        weight: z.string(),
      }),
    ),
  })
  .superRefine((values, ctx) => addSourceIssues(values.sources, ctx));

/** The values of the form that the first step asks for, as its schema reads them. */
export const getIdentityStepValues = (values: EntitlementFormValues) => ({
  description: values.description,
  displayOrder: values.displayOrder,
  groupSlugs: values.groupSlugs,
  icon: values.icon,
  name: values.name,
  slug: values.slug,
  userFacing: values.userFacing,
});

export const initialEntitlementFormValues: EntitlementFormValues = {
  name: '',
  slug: '',
  description: '',
  type: 'NUMBER',
  aggregationMethod: 'SUM',
  usageSource: 'CALCULATED_USAGE',
  sources: [],
  limitScope: 'INSTANCE',
  groupSlugs: [],
  icon: undefined,
  userFacing: false,
  displayOrder: 0,
  unitSingular: '',
  unitPlural: '',
  saleUnitSingular: '',
  saleUnitPlural: '',
  saleUnitFactor: undefined,
  resetPeriod: RESET_PERIOD_NONE,
  resetAnchor: 'CALENDAR',
};

/**
 * The values of the form for an entitlement: what a new one starts on, and, for
 * a stored one, its sources as the dialog that edits them opens on.
 */
export const getEntitlementFormDefaults = (
  entitlement?: Entitlement,
): EntitlementFormValues => {
  if (!entitlement) {
    return initialEntitlementFormValues;
  }

  return {
    aggregationMethod: entitlement.aggregationMethod,
    // Absent on a Boolean or a Config entitlement, which count nothing.
    limitScope: entitlement.limitScope,
    description: entitlement.description ?? '',
    groupSlugs:
      entitlement.entitlementGroups?.flatMap((group) =>
        group.slug ? [group.slug] : [],
      ) ?? [],
    icon: entitlement.icon ?? undefined,
    name: entitlement.name,
    // Blank on purpose: the slug is fixed once the entitlement exists, so the
    // field shows the stored one without feeding it into the validation or the
    // PUT (a slug that predates today's rules would otherwise block every edit).
    slug: '',
    type: entitlement.type,
    usageSource: entitlement.usageSource ?? 'CALCULATED_USAGE',
    // As the API wrote them back: its order, its canonical weights.
    sources: (entitlement.sources ?? []).map(({ entitlementSlug, weight }) => ({
      entitlementSlug,
      weight: canonicalWeight(weight),
    })),
    userFacing: entitlement.userFacing ?? false,
    displayOrder: entitlement.displayOrder ?? 0,
    warningThresholdPercent: entitlement.warningThresholdPercent,
    unitSingular: entitlement.unitSingular ?? '',
    unitPlural: entitlement.unitPlural ?? '',
    saleUnitSingular: entitlement.saleUnitSingular ?? '',
    saleUnitPlural: entitlement.saleUnitPlural ?? '',
    saleUnitFactor: entitlement.saleUnitFactor ?? undefined,
    resetPeriod: entitlement.resetPeriod ?? RESET_PERIOD_NONE,
    resetAnchor: entitlement.resetAnchor ?? 'CALENDAR',
  };
};
