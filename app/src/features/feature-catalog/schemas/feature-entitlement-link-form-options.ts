import { formOptions } from '@tanstack/react-form';
import { initialFeatureEntitlementLinkValues } from './feature-entitlement-link.schema';

// Shared by the hook that owns the form of a link and the section that renders it, so that the
// field is typed on the values of the form it belongs to.
export const featureEntitlementLinkFormOpts = formOptions({
  defaultValues: initialFeatureEntitlementLinkValues(),
});
