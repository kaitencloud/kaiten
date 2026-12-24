import { CircleCheck, TriangleAlert } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureWarning } from '@/api-client';
import { FEATURE_STAGE_LABEL_KEYS } from '@/domains/feature-catalog';
import type { FeatureStageOutcome } from '../../hooks/use-feature-stage-form';
import { featureWarningText } from '../../utils/feature-stage-warnings';

type FeatureStageResultProps = {
  outcome: FeatureStageOutcome;
};

/**
 * What a change of stage did and what it noticed: the stage the Feature is at, then each
 * warning, in the console's words when it has some for the code and in the API's otherwise.
 * A warning is not a refusal, so the change stands. The form that was sent is gone and took
 * the focus with it, so the focus goes to the heading of the result, which a screen reader
 * then reads, and the whole sits in a live region.
 */
export function FeatureStageResult({ outcome }: FeatureStageResultProps) {
  const { i18n, t } = useTranslation();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  function renderWarning(warning: FeatureWarning, index: number) {
    const text = featureWarningText(warning, i18n.language);

    return (
      <li className="flex items-start gap-2" key={`${warning.code}-${index}`}>
        <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
        {/* The names of deployment zones are as long as whoever named them made them. */}
        <span className="min-w-0 wrap-anywhere">
          {text ? t(text.key, text.values) : warning.message}
        </span>
      </li>
    );
  }

  return (
    <div className="space-y-4" role="status">
      <h3
        className="flex items-center gap-2 text-base font-medium outline-none"
        ref={heading}
        tabIndex={-1}
      >
        <CircleCheck
          aria-hidden
          className="size-5 shrink-0 text-success-subtle-foreground"
        />
        {t('Pages.Features.Stage.success', {
          stage: t(FEATURE_STAGE_LABEL_KEYS[outcome.stage]),
        })}
      </h3>
      <section
        aria-label={t('Pages.Features.Stage.Result.warnings')}
        className="rounded-lg border border-warning/40 bg-warning-subtle px-4 py-3 text-sm text-warning-subtle-foreground"
      >
        <ul className="space-y-2">{outcome.warnings.map(renderWarning)}</ul>
      </section>
    </div>
  );
}
