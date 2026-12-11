import {
  Activity,
  CalendarClock,
  CircleAlert,
  Clock,
  Moon,
  Ticket,
  TriangleAlert,
  Unplug,
  Waypoints,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import type { SignalKind } from '../logic/flag-signals';

export const FLAG_SIGNAL_ICONS = {
  'never-evaluated': CircleAlert,
  'rollout-complete': CircleAlert,
  'names-license-version': TriangleAlert,
  'unused-variant': Unplug,
  disabled: Moon,
  'rollout-running': Activity,
  'rollout-scheduled': CalendarClock,
  'voucher-grant': Ticket,
  'no-rule': Waypoints,
} satisfies Record<SignalKind, typeof Clock>;

export function FlagSignalBadges({
  signals,
  reasons,
}: {
  signals: readonly SignalKind[];
  reasons?: Partial<Record<SignalKind, string[]>>;
}) {
  const { t } = useTranslation();
  const renderSignal = (signal: SignalKind) => {
    const Icon = FLAG_SIGNAL_ICONS[signal];
    return (
      <Tooltip key={signal}>
        <TooltipTrigger
          render={
            <Badge
              className="gap-1 font-normal"
              tabIndex={0}
              variant="secondary"
            />
          }
        >
          <Icon aria-hidden className="size-3" />
          {t(`Pages.FeatureFlags.Attention.signals.${signal}`)}
        </TooltipTrigger>
        <TooltipContent className="max-w-sm">
          {t(`Pages.FeatureFlags.Attention.explanations.${signal}`)}
          {reasons?.[signal]?.length ? (
            <p className="mt-1 font-mono text-xs">
              {reasons[signal]?.join(', ')}
            </p>
          ) : null}
        </TooltipContent>
      </Tooltip>
    );
  };
  return (
    <div className="flex flex-wrap gap-1" data-testid="flag-signals">
      {[...new Set(signals)].map(renderSignal)}
    </div>
  );
}
