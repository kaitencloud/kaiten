import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import {
  FEATURE_STAGE_LABEL_KEYS,
  type FeatureStage,
  isFeatureStage,
} from '../logic';
import { FEATURE_STAGE_LOOKS } from './feature-stage-looks';

type FeatureStageBadgeProps = {
  className?: string;
  /** The contract types the stage optional; a Feature without one has no badge. */
  stage: FeatureStage | undefined;
};

/**
 * The stage of a Feature: an icon and its name on a tinted fill, the same six in every list
 * and page. It is a `div`, as the app's Badge is, so a sentence that holds one is not a `p`.
 * It draws nothing for a stage that is not there rather than invent one, and a stage this
 * build does not know as a neutral badge with the API's word, rather than fail the page.
 */
export function FeatureStageBadge({
  className,
  stage,
}: FeatureStageBadgeProps) {
  const { t } = useTranslation();
  if (!stage) {
    return null;
  }
  if (!isFeatureStage(stage)) {
    return (
      <Badge
        className={cn(
          'border-transparent bg-muted-foreground/8 whitespace-nowrap text-muted-foreground',
          className,
        )}
        data-stage={stage}
        variant="outline"
      >
        {String(stage)}
      </Badge>
    );
  }
  const { badge, Icon } = FEATURE_STAGE_LOOKS[stage];

  return (
    <Badge
      className={cn('gap-1 whitespace-nowrap', badge, className)}
      data-stage={stage}
      variant="outline"
    >
      <Icon aria-hidden className="size-3 shrink-0" />
      {t(FEATURE_STAGE_LABEL_KEYS[stage])}
    </Badge>
  );
}
