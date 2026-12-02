import { useQuery } from '@tanstack/react-query';
import {
  betaFeaturesFlagQueryOptions,
  demoSandboxFlagQueryOptions,
  planBillingFlagQueryOptions,
} from '@/lib/feature-flags';

/**
 * Whether this organization is a demo sandbox, which shows the demo banner and
 * the seed/reset card.
 *
 * Returns `false` while the evaluation is in flight, so the banner appears once
 * rather than flashing in and out.
 */
export function useDemoSandboxEnabled(): boolean {
  // The Cloud pilot serves status only; never offer the legacy seed/reset UI
  // against that backend. The default edition retains its existing behavior.
  const readOnly = import.meta.env.KAITEN_DEMO_STATUS_ONLY === true;
  const { data } = useQuery({
    ...demoSandboxFlagQueryOptions,
    enabled: !readOnly,
  });
  return !readOnly && (data ?? false);
}

/**
 * Whether this organization has the Plan & usage page. `false` while the
 * evaluation is in flight, so its card appears once rather than flashing.
 */
export function usePlanBillingEnabled(): boolean {
  return useQuery(planBillingFlagQueryOptions).data ?? false;
}

/**
 * Whether this organization has the Beta features page. `false` while the
 * evaluation is in flight, so its card appears once rather than flashing.
 */
export function useBetaFeaturesEnabled(): boolean {
  return useQuery(betaFeaturesFlagQueryOptions).data ?? false;
}
