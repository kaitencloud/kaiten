import { cn } from '@/lib/utils';
import type { FeatureStage } from '../logic';
import { FEATURE_STAGE_LOOKS } from './feature-stage-looks';

type FeatureStageMarkProps = {
  className?: string;
  stage: FeatureStage;
};

/**
 * A dot in the solid fill of a stage: it stands before the name of a stage in a list of
 * choices and marks an entry of a timeline. It is decoration, hidden from assistive
 * technology, and always sits beside the name of the stage or a sentence that says it.
 */
export function FeatureStageMark({ className, stage }: FeatureStageMarkProps) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block size-2.5 shrink-0 rounded-full',
        FEATURE_STAGE_LOOKS[stage].fill,
        className,
      )}
      data-stage-mark={stage}
    />
  );
}
