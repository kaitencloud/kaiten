import { z } from 'zod';
import type {
  InstanceWritable,
  License,
  PatchInstanceBody,
} from '@/api-client';
import { zInstanceWritable } from '@/api-client/zod.gen';

const instanceCreateInput = zInstanceWritable.pick({
  name: true,
  description: true,
  customerId: true,
  startLicenseDate: true,
  endLicenseDate: true,
});

export const instanceDetailsFormSchema = instanceCreateInput
  .pick({
    name: true,
    description: true,
    customerId: true,
  })
  .extend({
    name: z.string().min(3),
    customerId: z.string().min(1),
  });

// Typed metadata, one key per active MetadataField. The shape is org-defined
// at runtime, so the form schema can only say "an object" -- the per-key
// validation is the JSON Schema each field carries, run by `validateDynamicForm`
// against the descriptors the page fetched.
export const instanceMetadataFormSchema = z.object({
  metadata: z.record(z.string(), z.unknown()),
});

export const instanceLicenseFormSchema = z.object({
  licenseSlug: z.string().min(1),
  licenseDate: z.object({
    from: z.date(),
    to: z.date(),
  }),
});

// Accept an empty string so optional fields can be left blank in the form.
const optionalField = <TSchema extends z.ZodTypeAny>(schema: TSchema) =>
  schema.or(z.literal(''));

const toOptionalValue = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return !trimmed ? undefined : trimmed;
};

// The slug is asked on the creation form only: the update body does not accept
// it. It is optional — left empty, the API generates one.
const instanceSlugSchema = optionalField(zInstanceWritable.shape.slug.unwrap());

// What the first step of the creation form asks: the details, and the slug, which the name
// fills in as it is typed and which the person can change. Next opens the license step only
// when all of it is valid, so that a slug the name made too long, or one typed wrong, is
// stopped at the field and not carried to the last step.
export const instanceCreationDetailsFormSchema =
  instanceDetailsFormSchema.extend({ slug: instanceSlugSchema });

export const instanceFormSchema = instanceDetailsFormSchema
  .merge(instanceLicenseFormSchema)
  .merge(instanceMetadataFormSchema)
  .extend({
    slug: instanceSlugSchema,
    // An instance can be created without a zone and deployed later from the
    // instance list or its detail page, so this stays optional. It is exposed
    // on the creation form only: on an existing instance the zone changes
    // through the deploy/migrate action, which is what makes the API emit an
    // INSTANCE_DEPLOYMENT or INSTANCE_MIGRATION event.
    deploymentZoneId: optionalField(
      zInstanceWritable.shape.deploymentZoneId.unwrap(),
    ),
    // Commercial lifecycle stage is free-form and optional. It is persisted via a
    // dedicated PATCH (lifecycleStage) once the instance exists, not in the
    // creation body, so it lives on the form values but is left out of
    // instanceFormValuesToInstanceInput.
    lifecycleStage: z.string(),
  });

export type InstanceFormValues = z.infer<typeof instanceFormSchema>;

// A new object each time: the licence period starts when the form opens, not
// when this module loaded, which can be days earlier in a tab left open.
export const getInitialInstanceFormValues = (
  now = new Date(),
): InstanceFormValues => ({
  name: '',
  description: '',
  customerId: '',
  slug: '',
  deploymentZoneId: '',
  licenseSlug: '',
  metadata: {},
  lifecycleStage: '',
  licenseDate: {
    from: now,
    to: new Date(new Date(now).setFullYear(now.getFullYear() + 1)),
  },
});

// The creation body is built field by field, never by spreading the form
// values: they carry fields the body does not take (the license slug, the
// license window as dates, the lifecycle stage, which a PATCH sends once the
// instance exists). An empty slug or zone is left out: the API generates the
// slug, and an instance can be created without a zone and deployed later.
export const instanceFormValuesToInstanceInput = (
  formValues: InstanceFormValues,
  licenses: License[],
): InstanceWritable => {
  const {
    name,
    description,
    customerId,
    deploymentZoneId,
    licenseDate,
    licenseSlug,
    metadata,
    slug,
  } = formValues;
  const license = licenses.find((l) => l.slug === licenseSlug);
  return {
    name,
    description,
    customerId,
    licenseId: license!.id,
    metadata,
    startLicenseDate: licenseDate.from.toISOString(),
    endLicenseDate: licenseDate.to.toISOString(),
    deploymentZoneId: toOptionalValue(deploymentZoneId),
    slug: toOptionalValue(slug),
  };
};

export const instanceLifecycleStageToPatchBody = (
  lifecycleStage: string,
): PatchInstanceBody => ({
  lifecycleStage,
});
