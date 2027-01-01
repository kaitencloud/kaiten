import { z } from 'zod';

/**
 * What the address of the page of a Feature holds, so that a link gives the same view to
 * whoever opens it and a reload keeps it: whether each card of links shows the links that
 * ended too. A parameter is there, and `true`, when its switch is on, and absent when it is off.
 *
 * A link is not an API call: what does not read is dropped, parameter by parameter, and the
 * switch is off.
 */
export const featureDetailSearchSchema = z.object({
  endedEntitlements: z.literal(true).optional().catch(undefined),
  endedFlags: z.literal(true).optional().catch(undefined),
  endedReleases: z.literal(true).optional().catch(undefined),
});

export type FeatureDetailSearch = z.output<typeof featureDetailSearchSchema>;
