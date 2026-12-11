import { Link } from '@tanstack/react-router';
import type { FeatureFlag } from '@/api-client';

export function CalendarFlagLink({ flag }: { flag: FeatureFlag }) {
  return flag.slug ? (
    <Link
      className="font-medium underline-offset-4 hover:underline"
      to="/feature-flags/$featureFlagSlug"
      params={{ featureFlagSlug: flag.slug }}
    >
      {flag.name}
    </Link>
  ) : (
    <span className="font-medium">{flag.name}</span>
  );
}
