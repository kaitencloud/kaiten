import { useMemo, useState } from 'react';
import type { FeatureFlag } from '@/api-client';
import { rolloutCalendar } from './calendar-model';

export function useRolloutCalendar(flags: readonly FeatureFlag[], now?: Date) {
  const [mountedAt] = useState(() => now ?? new Date());
  const instant = now ?? mountedAt;
  return useMemo(() => rolloutCalendar(flags, instant), [flags, instant]);
}
