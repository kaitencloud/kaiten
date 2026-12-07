import { describe, expect, it } from 'vite-plus/test';
import { zLicenseWritable } from '@/api-client/zod.gen';
import { licenseFormSchema, type LicenseFormValues } from '../license.schema';

const ERRORS = 'Pages.Licenses.Mutation.Form.Errors';

const values = (name: string): LicenseFormValues => ({
  createAsDraft: false,
  description: '',
  name,
  slug: '',
  type: 'DEVELOPMENT',
  versionName: '',
});

const nameMessagesOf = (name: string) =>
  licenseFormSchema
    .safeParse(values(name))
    .error?.issues.filter((issue) => issue.path[0] === 'name')
    .map((issue) => issue.message) ?? [];

describe('licenseFormSchema', () => {
  it('asks for a name', () => {
    expect(nameMessagesOf('')).toEqual([`${ERRORS}.name`]);
  });

  it('holds the name to the length the contract does', () => {
    // Read from the contract, which the schema reads from too.
    const longest = zLicenseWritable.shape.name.maxLength ?? 0;

    expect(longest).toBeGreaterThan(0);
    expect(nameMessagesOf('x'.repeat(longest + 1))).toEqual([
      `${ERRORS}.nameTooLong`,
    ]);
    expect(nameMessagesOf('x'.repeat(longest))).toEqual([]);
  });
});
