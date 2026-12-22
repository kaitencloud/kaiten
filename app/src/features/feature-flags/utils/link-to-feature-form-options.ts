import { formOptions } from '@tanstack/react-form';
import { initialLinkToFeatureValues } from '../schemas/link-to-feature.schema';

// Shared by the hook that owns the form and the section that renders it, so that the fields are
// typed on the values of the form they belong to.
export const linkToFeatureFormOpts = formOptions({
  defaultValues: initialLinkToFeatureValues(),
});
