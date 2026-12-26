import { z } from 'zod';
import { zModelWritable } from '@/api-client/zod.gen';

export const modelFormSchema = zModelWritable.extend({
  // The console's rules come first and pipe into the generated ones: the validator
  // would otherwise show the words of the generated check, which runs before a rule
  // added to it.
  name: z.string().min(1, 'AI.nameRequired').pipe(zModelWritable.shape.name),
  vendor: z
    .string()
    .min(1, 'AI.vendorRequired')
    .pipe(zModelWritable.shape.vendor),
  slug: z
    .string()
    .min(2, 'AI.slugInvalid')
    .regex(/^[a-z0-9][a-z0-9-]*[a-z0-9]$/, 'AI.slugInvalid')
    .pipe(zModelWritable.shape.slug),
  status: zModelWritable.shape.status.removeDefault(),
  vendorCosts: zModelWritable.shape.vendorCosts
    .unwrap()
    .extend({
      currency: zModelWritable.shape.vendorCosts
        .unwrap()
        .shape.currency.removeDefault(),
    })
    .optional(),
});
