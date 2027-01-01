import { formOptions } from '@tanstack/react-form';
import { initialFeatureStageChangeValues } from './feature-stage-change.schema';

// Shared by the hook that owns the form of a change of stage and the sections that render it,
// so that the fields are typed on the values of the form they belong to.
export const featureStageFormOpts = formOptions({
  defaultValues: initialFeatureStageChangeValues(),
});
