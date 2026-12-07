import type { LicenseWritable } from '@/api-client';
import { zLicenseWritable } from '@/api-client/zod.gen';
import { capitalizeFromUpperCase } from '@/lib/utils';

export type LicenseType = LicenseWritable['type'];

/** The types a licence can have, in the order the forms offer them: the API's. */
export const LICENSE_TYPES: readonly LicenseType[] =
  zLicenseWritable.shape.type.options;

/** The key of what a licence type is called. */
export const licenseTypeLabelKey = (type: LicenseType) =>
  `Pages.Licenses.Mutation.Form.Types.${capitalizeFromUpperCase(type)}`;
