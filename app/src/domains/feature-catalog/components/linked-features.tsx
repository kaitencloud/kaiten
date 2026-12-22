import { Link } from '@tanstack/react-router';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { type LinkedFeaturesFilter, useLinkedFeatures } from '../hooks';
import { FeatureStageBadge } from './feature-stage-badge';
import { ReadProblem } from './read-problem';

type LinkedFeaturesProps = {
  /** The action of a row, at its end: what ends the link, for a screen that manages it. */
  action?: (feature: Feature) => ReactNode;
  /** What a row says of the link beside the stage of its Feature, such as its role. */
  children?: (feature: Feature) => ReactNode;
  /** What is said when the object is linked to no Feature. */
  emptyText: string;
  /** The flag or the entitlement whose Features are shown, by slug. */
  filter: LinkedFeaturesFilter;
  /** What is said to a session that may not list Features, in the words of the page that asks. */
  needsScopeText: string;
  /**
   * How many Features show before "Show n more". Every Feature shows when it is left out: a flag
   * serves one, so there is nothing to fold.
   */
  previewSize?: number;
};

type LinkedFeatureRowProps = {
  action?: ReactNode;
  children?: ReactNode;
  feature: Feature;
};

// The name, what is said of it under it, and the action at the end of the row: the row of a license
// in the card "Linked licenses" of an entitlement. The text fills a narrow card, and is no wider in
// a card as wide as the page, so that the action stays close to the Feature it concerns.
function LinkedFeatureRow({
  action,
  children,
  feature,
}: LinkedFeatureRowProps) {
  return (
    <li className="flex items-start gap-4" data-testid="linked-feature">
      <div className="grid max-w-xs min-w-0 flex-1 gap-1">
        <Link
          className="w-fit max-w-full min-w-0 text-sm font-medium break-words underline underline-offset-4"
          params={{ featureSlug: feature.slug }}
          to="/catalog/features/$featureSlug"
        >
          {feature.name}
        </Link>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <FeatureStageBadge className="shrink-0" stage={feature.stage} />
          {children}
        </div>
      </div>
      {/* The button is taller than the line of the name: it is drawn on that line. */}
      {action ? <div className="-mt-1.5 shrink-0">{action}</div> : null}
    </li>
  );
}

/**
 * The Features linked to a flag or to an entitlement: each by its name, as a link to its page,
 * with the badge of its stage. It reads them itself and draws what the read is in: a skeleton
 * while it waits, a sentence when the session may not list Features, the problem with a way to ask
 * again when the read fails, the sentence of the page when there is none, and the list. The page
 * that holds it stays whole whatever the read does. It writes nothing itself: a screen that manages
 * the links hands on the `action` at the end of each row, and as `children` what the row says of the
 * link beside the stage. When the list is folded, "Show n more" unfolds it and gives the focus to the
 * first Feature it adds.
 */
export function LinkedFeatures({
  action,
  children,
  emptyText,
  filter,
  needsScopeText,
  previewSize,
}: LinkedFeaturesProps) {
  const { t } = useTranslation();
  const { error, features, retry, state } = useLinkedFeatures(filter);
  const [expanded, setExpanded] = useState(false);
  const list = useRef<HTMLUListElement>(null);

  // "Show n more" goes away once it is pressed, with the focus: it goes to the first Feature
  // that was not shown before.
  useEffect(() => {
    if (expanded && previewSize !== undefined) {
      list.current?.querySelectorAll('a')[previewSize]?.focus();
    }
  }, [expanded, previewSize]);

  if (state === 'loading') {
    return (
      <Skeleton
        aria-busy="true"
        aria-label={t('Features.FeatureCatalog.linked.loading')}
        className="h-10 w-full"
        role="status"
      />
    );
  }
  if (state === 'needsScope') {
    return (
      <p
        className="text-sm text-muted-foreground"
        data-testid="linked-features-needs-scope"
        role="status"
      >
        {needsScopeText}
      </p>
    );
  }
  if (state === 'failed') {
    return (
      <ReadProblem
        error={error}
        onRetry={retry}
        testId="linked-features-problem"
        titleKey="Features.FeatureCatalog.linked.problem"
      />
    );
  }
  if (features.length === 0) {
    return (
      <p
        className="text-sm text-muted-foreground"
        data-testid="linked-features-empty"
      >
        {emptyText}
      </p>
    );
  }

  const shown =
    previewSize === undefined || expanded
      ? features
      : features.slice(0, previewSize);
  const hidden = features.length - shown.length;

  return (
    <>
      <ul className="grid gap-4" data-testid="linked-features" ref={list}>
        {shown.map((feature) => (
          <LinkedFeatureRow
            action={action?.(feature)}
            feature={feature}
            key={feature.id}
          >
            {children?.(feature)}
          </LinkedFeatureRow>
        ))}
      </ul>
      {hidden > 0 ? (
        <Button
          className="-ml-2 w-fit text-muted-foreground"
          onClick={() => setExpanded(true)}
          size="sm"
          type="button"
          variant="ghost"
        >
          {t('Features.FeatureCatalog.linked.more', { count: hidden })}
        </Button>
      ) : null}
    </>
  );
}
