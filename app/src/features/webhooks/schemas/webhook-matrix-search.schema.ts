import { z } from 'zod';

export const webhookMatrixSearchSchema = z.object({
  view: z.literal('matrix').optional().catch(undefined),
  unheard: z
    .union([z.literal(true), z.literal('true')])
    .optional()
    .catch(undefined),
});

export interface WebhooksPageSearch {
  view?: 'matrix';
  unheard?: true;
}

/** Table is the default; it never carries the matrix's filter. */
export function readWebhooksPageSearch(input: unknown): WebhooksPageSearch {
  const search = webhookMatrixSearchSchema.parse(input);
  return search.view === 'matrix'
    ? { view: 'matrix', ...(search.unheard ? { unheard: true as const } : {}) }
    : {};
}
