import { formOptions } from '@tanstack/react-form';
import { initialFeatureFlagLinkValues } from './feature-flag-link.schema';

// Shared by the hook that owns the form of a link and the section that renders it, so that the
// fields are typed on the values of the form they belong to.
export const featureFlagLinkFormOpts = formOptions({
  defaultValues: initialFeatureFlagLinkValues(),
});
