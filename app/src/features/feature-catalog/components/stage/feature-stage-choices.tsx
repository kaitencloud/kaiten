import { type Ref, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ChoiceButton } from '@/components/choice-button';
import RequiredMark from '@/components/form/required-mark';
import {
  FEATURE_STAGE_LABEL_KEYS,
  FEATURE_STAGES,
  FeatureStageMark,
  type FeatureStage,
} from '@/domains/feature-catalog';

type FeatureStageChoicesProps = {
  /** The stage the Feature is at: offered, marked as the current one, and not to be chosen. */
  current: FeatureStage | undefined;
  /** What is wrong with the choice, in words, when something is: it is announced and described. */
  error?: string;
  /** The group, for the dialog to put the focus on the first thing to decide. */
  groupRef?: Ref<HTMLFieldSetElement>;
  onSelect: (stage: FeatureStage) => void;
  /** The stage chosen, or none yet. */
  value: string;
};

/**
 * The six stages of the lifecycle, one to choose, each with its mark and its name. A stage
 * is never told by its colour alone. The one the Feature is at is listed and marked, and
 * cannot be chosen, since a move to the stage it is at is refused: it keeps its place in the
 * tab order, as a choice that cannot be made does in the app's `ChoiceButton`, and says why.
 * The group is a `fieldset` named by its legend, and each choice is pressed when chosen. What
 * is wrong with the choice, such as a stage the API refuses, is said under the group.
 */
export function FeatureStageChoices({
  current,
  error,
  groupRef,
  onSelect,
  value,
}: FeatureStageChoicesProps) {
  const { t } = useTranslation();
  const errorId = useId();

  function renderChoice(stage: FeatureStage) {
    const isCurrent = stage === current;

    return (
      <ChoiceButton
        detail={isCurrent ? t('Pages.Features.Stage.Form.current') : undefined}
        disabled={isCurrent}
        key={stage}
        label={t(FEATURE_STAGE_LABEL_KEYS[stage])}
        onSelect={() => onSelect(stage)}
        selected={value === stage}
        trailing={<FeatureStageMark stage={stage} />}
      />
    );
  }

  return (
    <fieldset
      aria-describedby={error ? errorId : undefined}
      aria-invalid={error ? true : undefined}
      className="grid min-w-0 gap-2"
      ref={groupRef}
    >
      <legend className="mb-2 flex items-center gap-1 text-sm leading-none font-medium">
        {t('Pages.Features.Stage.Form.Labels.stage')}
        <RequiredMark />
      </legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {FEATURE_STAGES.map(renderChoice)}
      </div>
      {error ? (
        <p
          className="text-destructive-subtle-foreground text-[0.8rem] font-medium"
          id={errorId}
          role="alert"
        >
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
