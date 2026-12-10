import { z } from 'zod';
import type { CustomerWritable } from '@/api-client';
import { zCustomer } from '@/api-client/zod.gen';
import { billingEmailSchema } from '@/domains/customer-management';
import { generateSlug } from '@/functionals/slug';
import { isShadowedCustomerSlug } from '../utils/customer-path';
import type { RefusalFields } from '@/domains/billing';

const customerDomainSchema = z
  .string()
  .refine(
    (domain) =>
      domain === '' || zCustomer.shape.domain.safeParse(domain).success,
    {
      message: 'Pages.Customers.Mutation.Form.Errors.domain',
    },
  );

// Accept an empty string so the optional slug can be left blank in the form.
const optionalField = <TSchema extends z.ZodTypeAny>(schema: TSchema) =>
  schema.or(z.literal(''));

export const customerFormSchema = zCustomer
  .pick({
    externalCustomerId: true,
  })
  .extend({
    name: z.string().min(1, {
      message: 'Pages.Customers.Mutation.Form.Errors.name',
    }),
    domain: customerDomainSchema,
    // Optional, and empty to have none: at most 254 characters, as the API takes it.
    billingEmail: billingEmailSchema,
    // Optional — left empty, the API generates the slug. Create-only: an
    // update rejects a slug that differs from the current one with a 422.
    slug: optionalField(zCustomer.shape.slug.unwrap()),
  });

export type CustomerFormValues = z.infer<typeof customerFormSchema>;

/**
 * What a new customer is checked against: the schema above, and a slug that no static
 * route of `/customers` takes. Such a slug would make the page of the customer
 * unreachable at its own address. A slug left blank is the one the API makes from the
 * name, by the rule of the field, so that is the one checked then. The editors of the
 * customer's page check a field against `customerFormSchema`, which has no rule on the
 * slug: a customer an API client made with one stays editable.
 */
export const createCustomerFormSchema = customerFormSchema.superRefine(
  (values, context) => {
    const slug = values.slug === '' ? generateSlug(values.name) : values.slug;

    if (isShadowedCustomerSlug(slug)) {
      context.addIssue({
        code: 'custom',
        message: 'Pages.Customers.Mutation.Form.Errors.slugShadowed',
        path: ['slug'],
      });
    }
  },
);

export const initialCustomerFormValues: CustomerFormValues = {
  name: '',
  externalCustomerId: '',
  domain: '',
  billingEmail: '',
  slug: '',
};

const toOptionalField = (
  value: string | null | undefined,
): string | undefined =>
  value == null || value.trim() === '' ? undefined : value;

export const customerFormValuesToCreateBody = (
  values: CustomerFormValues,
): CustomerWritable => ({
  name: values.name,
  externalCustomerId: toOptionalField(values.externalCustomerId),
  domain: toOptionalField(values.domain),
  // A customer is created with an address or without one.
  billingEmail: toOptionalField(values.billingEmail.trim()),
  slug: toOptionalField(values.slug),
});

/**
 * Where a refusal of the API is shown on the form: the address, whose check the
 * form repeats, is refused by the API with a code of its own on create and update.
 * Anything else is a toast.
 */
export const CUSTOMER_REFUSAL_FIELDS = {
  byCode: {
    'CreateCustomer.InvalidBillingEmail': 'billingEmail',
    'UpdateCustomer.InvalidBillingEmail': 'billingEmail',
  },
} as const satisfies RefusalFields;
