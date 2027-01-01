import { Link } from '@tanstack/react-router';
import type { TimelineRelease } from '../../utils/feature-timeline-rows';

type TimelineReleaseReferenceProps = {
  release: TimelineRelease;
};

/**
 * The version of a Release an entry names, the one a change of stage came with or a linked one:
 * a link to its page while the Release exists, and plain text once it was deleted, for the
 * entry keeps its version but no page is left to open.
 */
export function TimelineReleaseReference({
  release,
}: TimelineReleaseReferenceProps) {
  if (!release.linked) {
    return (
      <span className="font-medium text-foreground">{release.version}</span>
    );
  }

  return (
    <Link
      className="font-medium text-foreground underline underline-offset-4"
      params={{ releaseSlug: release.slug }}
      to="/releases/$releaseSlug"
    >
      {release.version}
    </Link>
  );
}
