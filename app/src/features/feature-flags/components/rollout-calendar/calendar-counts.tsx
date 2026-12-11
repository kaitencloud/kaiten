import { Activity, CalendarClock, CircleCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { StatCard, ToggleStatCard } from '@/functionals/stat-card';
import type { RolloutState } from '../../rollout/logic/flag-serving';
import { ROLLOUT_STATES } from './calendar-model';

export const STATE_ICONS = {
  running: Activity,
  scheduled: CalendarClock,
  complete: CircleCheck,
};

export function CalendarCounts({
  counts,
  active,
  onChange,
}: {
  counts: Record<RolloutState, number>;
  active?: RolloutState;
  onChange?: (state: RolloutState | undefined) => void;
}) {
  const { t } = useTranslation();
  function renderCount(state: RolloutState) {
    const Icon = STATE_ICONS[state];
    const pressed = active === state;
    return (
      <ToggleStatCard
        key={state}
        data-testid={`rollout-count-${state}`}
        data-count={counts[state]}
        disabled={counts[state] === 0 && !pressed}
        icon={<Icon aria-hidden />}
        label={t(`Pages.FeatureFlags.Calendar.counts.${state}`)}
        helper={
          <span className="sr-only">
            {t('Pages.FeatureFlags.Calendar.countsScope')}
          </span>
        }
        onPress={() => onChange?.(pressed ? undefined : state)}
        pressed={pressed}
        value={counts[state]}
      />
    );
  }
  return (
    <section aria-label={t('Pages.FeatureFlags.Calendar.countsLabel')}>
      <StatCard.Row columnsClassName="md:grid-cols-3 xl:grid-cols-3" dense>
        {ROLLOUT_STATES.map(renderCount)}
      </StatCard.Row>
    </section>
  );
}
