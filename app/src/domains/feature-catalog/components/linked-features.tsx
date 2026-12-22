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
  /**
   * What a row carries under the name of its Feature, for a screen that manages the link: its
   * role, the action that ends it. A card that only shows leaves it out.
   */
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
  children?: ReactNode;
  feature: Feature;
};

function LinkedFeatureRow({ children, feature }: LinkedFeatureRowProps) {
  return (
    <li className="grid gap-3" data-testid="linked-feature">
      <div className="flex items-start justify-between gap-4">
        <Link
          className="min-w-0 text-sm font-medium break-words hover:underline"
          params={{ featureSlug: feature.slug }}
          to="/catalog/features/$featureSlug"
        >
          {feature.name}
        </Link>
        <FeatureStageBadge className="shrink-0" stage={feature.stage} />
      </div>
      {children}
    </li>
  );
}

/**
 * The Features linked to a flag or to an entitlement: each by its name, as a link to its page,
 * with the badge of its stage. It reads them itself and draws what the read is in: a skeleton
 * while it waits, a sentence when the session may not list Features, the problem with a way to ask
 * again when the read fails, the sentence of the page when there is none, and the list. The page
 * that holds it stays whole whatever the read does. It writes nothing itself: what a screen does to
 * a link it hands on as `children`, drawn under each Feature. When the list is folded, "Show n more" unfolds it and gives the focus
 * to the first Feature it adds.
 */
export function LinkedFeatures({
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
      <ul className="grid gap-3" data-testid="linked-features" ref={list}>
        {shown.map((feature) => (
          <LinkedFeatureRow feature={feature} key={feature.id}>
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
