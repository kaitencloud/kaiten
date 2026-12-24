import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  canPerformAction,
  useBillingCapabilities,
  useGrantedScopes,
} from '@/domains/billing';
import { useAppSettings } from '@/hooks/use-app-settings';
import type { TourId, TourNeed } from './tours';
import {
  needsOf,
  nextTourOf,
  readWorkAreas,
  type WorkAreaId,
} from './work-areas';

/** The tours this person is offered, and how one starts from wherever they are. */
export function useTours() {
  const router = useRouter();
  const { t } = useTranslation();
  const { isEnabled: hasBilling } = useBillingCapabilities();
  // As the buttons of the console: nothing is offered while the token is being read, and
  // everything when it does not say what it carries, since the API decides.
  const { isPending, scopes } = useGrantedScopes();
  const {
    settings: { workAreas: stored },
  } = useAppSettings();

  const meets = (need: TourNeed) =>
    need === 'billing'
      ? hasBilling
      : !isPending && canPerformAction(scopes, need);
  const isOffered = (id: TourId) => needsOf(id).every(meets);

  // One tour at a time, and none that outlives the onboarding (the flag switched off).
  const stopTour = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => stopTour.current?.(), []);

  /** `areas` is what the person came to do, when they said so a moment ago. */
  const startTour = async (
    id: TourId,
    areas: WorkAreaId[] = readWorkAreas(stored) ?? [],
  ) => {
    const { runTour } = await import('./run-tour');
    const nextId = nextTourOf(id, areas, isOffered);

    stopTour.current?.();
    stopTour.current = runTour(id, {
      router,
      t,
      meets,
      next: nextId && {
        id: nextId,
        start: () => void startTour(nextId, areas),
      },
    });
  };

  return { isOffered, startTour };
}
