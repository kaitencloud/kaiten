import type { DeploymentZoneWritable } from '@/api-client';
import type { DeploymentZoneFormValues } from '../schemas/deployment-zone.schema';

// The body of a creation, built from the form's writable fields. A zone is
// edited in place on its page, through `deploymentZoneToUpdateBody`, which
// never carries a release or a slug.
export const deploymentZoneFormValuesToWriteBody = (
  values: DeploymentZoneFormValues,
): DeploymentZoneWritable => {
  const trimmedSlug = values.slug?.trim();
  return {
    ...values,
    releaseId: values.releaseId ?? undefined,
    // Left empty, omit it so the API generates the slug.
    slug: trimmedSlug || undefined,
  };
};
