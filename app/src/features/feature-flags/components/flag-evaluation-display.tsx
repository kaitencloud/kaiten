import { useTranslation } from 'react-i18next';
import { formatDate, formatNumber } from '@/lib/format-date';
import type { FlagEvaluation } from '../hooks/use-flag-evaluations';

export function FlagEvaluationDisplay({
  evaluation,
}: {
  evaluation?: FlagEvaluation;
}) {
  const { t } = useTranslation();
  if (!evaluation) return null;
  const date = formatDate(evaluation.since, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return (
    <div
      className="min-w-24 space-y-1 text-xs tabular-nums"
      data-testid="flag-evaluations"
    >
      <span
        title={t('Pages.FeatureFlags.Attention.evaluations.since', { date })}
      >
        {evaluation.count === 0
          ? t('Pages.FeatureFlags.Attention.evaluations.none', { date })
          : formatNumber(evaluation.count)}
      </span>
      <div aria-hidden className="h-1 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary"
          style={{ width: `${evaluation.ratio * 100}%` }}
        />
      </div>
    </div>
  );
}
