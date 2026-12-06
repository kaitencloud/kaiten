import { z } from 'zod';
import type { LicenseWritable } from '@/api-client';
import { zLicenseWritable } from '@/api-client/zod.gen';
import { checkLicenseName } from './license-name.schema';

/** The choice of starting empty, in the "start from" select. */
export const START_EMPTY = '-';

// A new licence, opened from the matrix as a column: a new family, made a
// draft. Its name and type come from the contract (the name trimmed, then held
// to the contract's length); where it starts from (empty, or the grants of a
// version shown) is the form's own.
export const matrixNewLicenseSchema = zLicenseWritable
  .pick({ type: true })
  .extend({
    from: z.string(),
    name: z
      .string()
      .trim()
      .superRefine(
        checkLicenseName({
          empty: 'Pages.Licenses.Matrix.NewLicense.Errors.name',
          tooLong: 'Pages.Licenses.Matrix.NewLicense.Errors.nameTooLong',
        }),
      ),
  });

export type MatrixNewLicenseValues = z.infer<typeof matrixNewLicenseSchema>;

export const initialMatrixNewLicenseValues: MatrixNewLicenseValues = {
  from: START_EMPTY,
  name: '',
  type: 'DEVELOPMENT',
};

/** What creates the licence: a new family (no family named), as a draft, stated. */
export const matrixNewLicenseBody = (
  values: MatrixNewLicenseValues,
): LicenseWritable => ({
  description: '',
  isDefault: false,
  lifecycleState: 'DRAFT',
  name: values.name.trim(),
  type: values.type,
});
