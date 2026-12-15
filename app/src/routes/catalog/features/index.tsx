import { createFileRoute } from '@tanstack/react-router';
import {
  FeaturesPageContent,
  featuresQueryOptions,
} from '@/features/feature-catalog';

export const Route = createFileRoute('/catalog/features/')({
  component: FeaturesPageContent,
  // Loads every Feature, like the other list pages load theirs.
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(featuresQueryOptions),
});
