import { useRef, useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useBillingCapabilities } from '@/domains/billing';
import { useAppSettings } from '@/hooks/use-app-settings';
import type { TourId } from '../tours';
import { useStartTour } from '../use-start-tour';
import { readWorkAreas, type WorkAreaId, workAreaIds } from '../work-areas';
import { GuidedToursMenu } from './guided-tours-menu';
import { WorkAreasForm } from './work-areas-form';

/**
 * The onboarding: a person is asked once what they come to do, may pass the question,
 * and is offered a tour of it. The menu of the header starts any tour, and asks again.
 */
export function GuidedTours() {
  const {
    settings: { workAreas: stored },
    setWorkAreas,
  } = useAppSettings();
  const answer = readWorkAreas(stored);
  const { isEnabled: hasBilling } = useBillingCapabilities();
  const [isChanging, setIsChanging] = useState(false);
  const startTour = useStartTour();
  // Started once the dialog is gone, which gives the focus back as it closes.
  const nextTour = useRef<TourId | undefined>(undefined);

  const handleSubmit = (selected: WorkAreaId[], tour?: TourId) => {
    nextTour.current = tour;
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
      void startTour(nextTour.current);
      nextTour.current = undefined;
    }
  };

  return (
    <>
      <GuidedToursMenu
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
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
