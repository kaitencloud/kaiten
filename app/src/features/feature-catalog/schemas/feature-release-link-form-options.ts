import { formOptions } from '@tanstack/react-form';
import { initialFeatureReleaseLinkValues } from './feature-release-link.schema';

// Shared by the hook that owns the form of a link and the section that renders it, so that the
// field is typed on the values of the form it belongs to.
export const featureReleaseLinkFormOpts = formOptions({
  defaultValues: initialFeatureReleaseLinkValues(),
});
