import { useRef, useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useBillingCapabilities } from '@/domains/billing';
import { useAppSettings } from '@/hooks/use-app-settings';
import type { TourId } from '../tours';
import { useTours } from '../use-tours';
import {
  areasWithTours,
  firstTourOf,
  readWorkAreas,
  WELCOME_TOUR,
  type WorkAreaId,
  workAreaIds,
} from '../work-areas';
import { GuidedToursMenu } from './guided-tours-menu';
import { WorkAreasForm } from './work-areas-form';

/**
 * The onboarding: a person is asked once what they come to do, may pass the question,
 * and is offered a tour. The menu of the header starts any tour, and asks again.
 */
export function GuidedTours() {
  const {
    settings: { workAreas: stored },
    setWorkAreas,
  } = useAppSettings();
  const answer = readWorkAreas(stored);
  const { isEnabled: hasBilling } = useBillingCapabilities();
  const [isChanging, setIsChanging] = useState(false);
  const { isOffered, startTour } = useTours();
  // Started once the dialog is gone, which gives the focus back as it closes.
  const nextTour = useRef<{ id: TourId; areas: WorkAreaId[] } | undefined>(
    undefined,
  );

  // A person who just arrived is shown the map of the console first, which leads to the tour
  // of what they came to do. One who changes their answer has seen it: they get that tour.
  const tourOf = (selected: WorkAreaId[]) => {
    if (answer) {
      return firstTourOf(selected, isOffered);
    }
    return selected.length > 0 ? WELCOME_TOUR : undefined;
  };

  const handleSubmit = (selected: WorkAreaId[], tour?: TourId) => {
    nextTour.current = tour && { id: tour, areas: selected };
    setWorkAreas(selected);
    setIsChanging(false);
  };
  const handleOpenChange = (open: boolean) => {
    // Closed without an answer: passed, and not asked again.
    if (!open && !answer) {
      setWorkAreas([]);
    }
    setIsChanging(open);
  };
  const handleOpenChangeComplete = (open: boolean) => {
    if (!open && nextTour.current) {
      const { id, areas } = nextTour.current;
      nextTour.current = undefined;
      void startTour(id, areas);
    }
  };

  return (
    <>
      <GuidedToursMenu
        areas={areasWithTours(isOffered)}
        onChangeAnswer={() => setIsChanging(true)}
        onStart={(id) => void startTour(id)}
      />
      <Dialog
        onOpenChange={handleOpenChange}
        onOpenChangeComplete={handleOpenChangeComplete}
        open={isChanging || !answer}
      >
        <DialogContent variant="form">
          <WorkAreasForm
            initial={answer ?? []}
            offered={workAreaIds.filter((id) => id !== 'billing' || hasBilling)}
            onSubmit={handleSubmit}
            tourOf={tourOf}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
