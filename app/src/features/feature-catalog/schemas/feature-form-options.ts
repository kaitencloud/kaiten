import { formOptions } from '@tanstack/react-form';
import { initialFeatureFormValues } from './feature-form.schema';

// Shared by the hook that owns the form and the sections that render it, so that the
// fields are typed on the values of the form they belong to.
export const featureFormOpts = formOptions({
  defaultValues: initialFeatureFormValues(),
});
