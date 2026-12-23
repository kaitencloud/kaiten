import { Link } from '@tanstack/react-router';
import type { ReleaseLinkRow } from '../../utils/feature-release-links';

/**
 * The Release a link names: its version and its slug. While the Release exists the version is a
 * link to its page; once it is deleted, the version the Release had is plain text.
 */
export function ReleaseCell({ row }: { row: ReleaseLinkRow }) {
  const { release } = row.link;

  return (
    <div className="space-y-0.5 whitespace-normal">
      <p className="font-medium wrap-anywhere">
        {row.pageSlug === null ? (
          release.version
        ) : (
          <Link
            className="underline-offset-4 hover:underline"
            params={{ releaseSlug: row.pageSlug }}
            to="/releases/$releaseSlug"
          >
            {release.version}
          </Link>
        )}
      </p>
      <p className="font-mono text-xs wrap-anywhere text-muted-foreground">
        {release.slug}
      </p>
    </div>
  );
}
