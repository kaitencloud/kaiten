import { Link } from '@tanstack/react-router';
import type { FeatureFlag } from '@/api-client';

/** The name of a flag, as a link to its page. `label` names it where a flag is listed twice. */
export function FlagLink({
  flag,
  label,
}: {
  flag: FeatureFlag;
  label?: string;
}) {
  return flag.slug ? (
    <Link
      aria-label={label}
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
