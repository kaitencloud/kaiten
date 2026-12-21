import { Activity, CircleAlert, Moon, Ticket, Waypoints } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { StatCard, ToggleStatCard } from '@/functionals/stat-card';
import {
  countSignal,
  type FlagReading,
  type SignalFilter,
} from '@/domains/flag-signals';

type FeatureFlagStatsCardsProps = {
  rows: readonly FlagReading[];
  keys: readonly SignalFilter[];
  active?: SignalFilter;
  onChange: (signal: SignalFilter | undefined) => void;
};
const ICONS = {
  rollout: Activity,
  cleanup: CircleAlert,
  'never-evaluated': CircleAlert,
  disabled: Moon,
  'no-rule': Waypoints,
  voucher: Ticket,
};

export function FeatureFlagStatsCards({
  rows,
  keys,
  active,
  onChange,
}: FeatureFlagStatsCardsProps) {
  const { t } = useTranslation();
  const scopeId = useId();
  const renderCount = (signal: SignalFilter) => {
    const count = countSignal(rows, signal);
    const pressed = active === signal;
    const Icon = ICONS[signal];
    return (
      <ToggleStatCard
        aria-describedby={scopeId}
        data-count={count}
        data-signal={signal}
        data-testid={`flag-signal-${signal}`}
        disabled={count === 0 && !pressed}
        icon={<Icon aria-hidden />}
        key={signal}
        label={t(`Pages.FeatureFlags.Attention.counts.${signal}`)}
        onPress={() => onChange(pressed ? undefined : signal)}
        pressed={pressed}
        value={count}
      />
    );
  };
  return (
    <section
      aria-describedby={scopeId}
      aria-label={t('Pages.FeatureFlags.Attention.counts.label')}
    >
      <p className="sr-only" id={scopeId}>
        {t('Pages.FeatureFlags.Attention.counts.scope')}
      </p>
      <StatCard.Row columnsClassName="md:grid-cols-3 xl:grid-cols-6" dense>
        {keys.map(renderCount)}
      </StatCard.Row>
    </section>
  );
}
