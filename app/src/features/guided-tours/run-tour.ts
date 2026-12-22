import type { AnyRouter } from '@tanstack/react-router';
import { driver } from 'driver.js';
import type { TFunction } from 'i18next';
import { buttonVariants } from '@/components/ui/button';
import { type TourId, type TourStep, tours } from './tours';
import './guided-tour.css';

/** How long a step waits for its target: the page or the dialog that holds it may still load. */
const TARGET_WAIT_MS = 5000;

const classes = (variant: 'default' | 'outline') =>
  buttonVariants({ size: 'sm', variant }).split(' ');

/** Loaded on demand (see `useStartTour`), so that driver.js stays out of the first load. */
export function runTour(id: TourId, router: AnyRouter, t: TFunction) {
  const steps: TourStep[] = tours[id];
  const text = (step: TourStep, part: 'title' | 'text') =>
    t(`Features.GuidedTours.${id}.${step.id}.${part}`);

  const goTo = async (index: number) => {
    const step = steps[index];
    if (!step) {
      tour.destroy();
      return;
    }
    if (step.path && router.state.location.pathname !== step.path) {
      await router.navigate({ to: step.path });
    }
    // Closed while the page was loading.
    if (tour.isActive()) {
      tour.moveTo(index);
    }
  };

  const tour = driver({
    animate: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    // A stray click does not lose the tour: Escape and the close button end it.
    overlayClickBehavior: 'none',
    overlayOpacity: 0.6,
    stagePadding: 6,
    stageRadius: 8,
    waitForElement: TARGET_WAIT_MS,
    showProgress: true,
    progressText: '{{current}} / {{total}}',
    nextBtnText: t('Features.GuidedTours.next'),
    prevBtnText: t('Features.GuidedTours.previous'),
    doneBtnText: t('Features.GuidedTours.finish'),
    closeBtnLabel: t('Features.GuidedTours.close'),
    onNextClick: (_element, _step, { index = 0 }) => void goTo(index + 1),
    onPrevClick: (_element, _step, { index = 0 }) => void goTo(index - 1),
    // The target is not there for this person (a narrow screen, a missing right) or went away
    // (the dialog was closed): carry on, rather than ask for a click on nothing.
    onElementMissing: (_element, _step, { index = 0 }) => {
      void goTo(index + 1);
      return false;
    },
    onPopoverRender: ({ nextButton, previousButton }) => {
      nextButton.classList.add(...classes('default'));
      previousButton.classList.add(...classes('outline'));
    },
    steps: steps.map((step) => ({
      element: step.target,
      advanceOn: step.click ? 'click' : false,
      disableActiveInteraction: !step.click && !step.interactive,
      popover: {
        title: text(step, 'title'),
        description: text(step, 'text'),
        showButtons: step.click
          ? ['previous', 'close']
          : ['next', 'previous', 'close'],
      },
    })),
  });

  tour.drive();
}
