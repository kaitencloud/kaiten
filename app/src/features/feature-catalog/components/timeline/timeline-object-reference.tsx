import { Link } from '@tanstack/react-router';
import type { TimelineRow } from '../../utils/feature-timeline-rows';

type TimelineObjectReferenceProps = {
  row: Extract<TimelineRow, { kind: 'entitlementLink' | 'flagLink' }>;
};

const NAME_CLASS_NAME = 'font-medium text-foreground';
const LINK_CLASS_NAME = `${NAME_CLASS_NAME} underline underline-offset-4`;

/**
 * The name a flag or an entitlement had when the fact happened: a link to its page while it
 * exists, and plain text once it was deleted, for the entry keeps its name but no page is left
 * to open.
 */
export function TimelineObjectReference({ row }: TimelineObjectReferenceProps) {
  const { name, pageSlug } = row;

  if (pageSlug === null) {
    return <span className={NAME_CLASS_NAME}>{name}</span>;
  }
  if (row.kind === 'flagLink') {
    return (
      <Link
        className={LINK_CLASS_NAME}
        params={{ featureFlagSlug: pageSlug }}
        to="/feature-flags/$featureFlagSlug"
      >
        {name}
      </Link>
    );
  }

  return (
    <Link
      className={LINK_CLASS_NAME}
      params={{ entitlementSlug: pageSlug }}
      to="/catalog/entitlements/$entitlementSlug"
    >
      {name}
    </Link>
  );
}
