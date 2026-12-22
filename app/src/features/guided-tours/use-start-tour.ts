import { useRouter } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { TourId } from './tours';

/** Starts a tour from wherever the person is. */
export function useStartTour() {
  const router = useRouter();
  const { t } = useTranslation();

  return async (id: TourId) => {
    const { runTour } = await import('./run-tour');
    runTour(id, router, t);
  };
}
