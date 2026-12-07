import type { z } from 'zod';
import { zLicenseWritable } from '@/api-client/zod.gen';

/** The words of the two refusals of a licence's name, as i18n keys. */
export type LicenseNameMessages = { empty: string; tooLong: string };

/**
 * Holds a licence's name to the contract's rule (`zLicenseWritable.shape.name`:
 * a length from 1 to its `maxLength`), in the form's words: none given, or too
 * long. The bounds are never written here, so a change of them in the API moves
 * the form too.
 */
export const checkLicenseName =
  (messages: LicenseNameMessages) => (name: string, ctx: z.RefinementCtx) => {
    const { error } = zLicenseWritable.shape.name.safeParse(name);
    for (const issue of error?.issues ?? []) {
      ctx.addIssue({
        code: 'custom',
        message: issue.code === 'too_big' ? messages.tooLong : messages.empty,
      });
    }
  };
