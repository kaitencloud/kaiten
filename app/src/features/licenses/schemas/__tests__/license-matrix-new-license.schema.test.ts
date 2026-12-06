import { describe, expect, it } from 'vite-plus/test';
import { zLicenseWritable } from '@/api-client/zod.gen';
import en from '@/lib/i18n/locales/en';
import fr from '@/lib/i18n/locales/fr';
import {
  initialMatrixNewLicenseValues,
  matrixNewLicenseSchema,
} from '../license-matrix-new-license.schema';

const ERRORS = 'Pages.Licenses.Matrix.NewLicense.Errors';

const messagesOf = (name: string) =>
  matrixNewLicenseSchema
    .safeParse({ ...initialMatrixNewLicenseValues, name })
    .error?.issues.map((issue) => issue.message) ?? [];

describe('matrixNewLicenseSchema', () => {
  it('asks for a name, spaces alone being none', () => {
    expect(messagesOf('')).toEqual([`${ERRORS}.name`]);
    expect(messagesOf('   ')).toEqual([`${ERRORS}.name`]);
  });

  it('holds the name to the length the contract does, counted once trimmed', () => {
    // Read from the contract, which the schema reads from too: a change of the
    // bound there moves both.
    const longest = zLicenseWritable.shape.name.maxLength ?? 0;

    expect(longest).toBeGreaterThan(0);
    expect(messagesOf('x'.repeat(longest + 1))).toEqual([
      `${ERRORS}.nameTooLong`,
    ]);
    expect(messagesOf(` ${'x'.repeat(longest)} `)).toEqual([]);
  });

  it('says the bound the contract sets, in both languages, on the matrix and on the License form', () => {
    // The field shows a key without values: the number is in the words, and
    // this holds them to the contract.
    const longest = String(zLicenseWritable.shape.name.maxLength);

    for (const locale of [en, fr]) {
      const { Licenses } = locale.Pages;
      expect(Licenses.Matrix.NewLicense.Errors.nameTooLong).toContain(longest);
      expect(Licenses.Mutation.Form.Errors.nameTooLong).toContain(longest);
    }
  });
});
